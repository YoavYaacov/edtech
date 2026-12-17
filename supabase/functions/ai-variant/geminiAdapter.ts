// Google Gemini adapter for variant proposals. Same provider, model and key handling as ai-review (shared constants);
// the key is read by index.ts from a server-side secret and sent ONLY in the x-goog-api-key header.
// Transient failures (overload, quota, network, timeout) are retried automatically, up to 3 attempts within a
// fixed time budget (../ai-review/retry.ts). If every attempt fails => "ai_busy".
import { VariantError } from "./errors.ts";
import type { VariantErrorType } from "./errors.ts";
import { GEMINI_MODEL, GEMINI_PROVIDER, classifyHttpFailure } from "../ai-review/geminiAdapter.ts";
import { buildPrompt, newBoundary } from "./prompt.ts";
import { RESULT_JSON_SCHEMA, validateResult } from "./schema.ts";
import type { Expectation, VariantResult } from "./schema.ts";
import type { VariantPayload } from "./context.ts";
import type { VariantProvider } from "./provider.ts";
import { logRetry, runWithRetry } from "../ai-review/retry.ts";
import type { RetryConfig } from "../ai-review/retry.ts";

export const VARIANT_TIMEOUT_MS = 40_000; // one attempt: a whole question (body + code + solution + hints) is more output than a review
export const VARIANT_TOTAL_BUDGET_MS = 100_000; // all attempts + waits; client waits 110s
export const VARIANT_MIN_ATTEMPT_MS = 15_000;
const BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

export interface GeminiConfig {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  makeBoundary?: () => string;
  retry?: Partial<RetryConfig>; // tests: { maxAttempts: 1 } disables retries
}

export function buildGeminiRequestBody(payload: VariantPayload, boundary: string) {
  const { system, user } = buildPrompt(payload, boundary);
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 16384, responseMimeType: "application/json", responseJsonSchema: RESULT_JSON_SCHEMA },
  };
}

export function createGeminiVariantAdapter(cfg: GeminiConfig): VariantProvider {
  const model = cfg.model ?? GEMINI_MODEL;
  const timeoutMs = cfg.timeoutMs ?? VARIANT_TIMEOUT_MS;
  const doFetch = cfg.fetchImpl ?? fetch;
  const makeBoundary = cfg.makeBoundary ?? newBoundary;

  async function callOnce(body: unknown, expect: Expectation, attemptTimeoutMs: number): Promise<VariantResult> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), attemptTimeoutMs);
    try {
      let res: Response;
      try {
        res = await doFetch(`${BASE_URL}/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
      } catch (e) {
        if (ctrl.signal.aborted || (e as Error)?.name === "AbortError" || (e as Error)?.name === "TimeoutError") throw new VariantError("timeout", "aborted");
        throw new VariantError("no_connection", "fetch_failed");
      }
      // deno-lint-ignore no-explicit-any
      let json: any;
      try {
        json = await res.json();
      } catch {
        if (ctrl.signal.aborted) throw new VariantError("timeout", "aborted_body");
        if (!res.ok) throw new VariantError(classifyHttpFailure(res.status, undefined).errorType as VariantErrorType);
        throw new VariantError("invalid_output", "response_not_json");
      }
      if (!res.ok) throw new VariantError(classifyHttpFailure(res.status, json?.error?.status).errorType as VariantErrorType, `http_${res.status}`);
      if (json?.promptFeedback?.blockReason) throw new VariantError("invalid_output", "blocked");
      const cand = json?.candidates?.[0];
      if (!cand || (cand.finishReason && cand.finishReason !== "STOP")) throw new VariantError("invalid_output", "no_complete_candidate");
      // deno-lint-ignore no-explicit-any
      const text = (cand.content?.parts ?? []).map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("");
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch { throw new VariantError("invalid_output", "not_json"); }
      return validateResult(parsed, expect);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    provider: GEMINI_PROVIDER,
    model,
    async proposeVariant(input: VariantPayload, expect: Expectation): Promise<VariantResult> {
      const body = buildGeminiRequestBody(input, makeBoundary());
      const out = await runWithRetry(
        (t) => callOnce(body, expect, t),
        (e) => (e instanceof VariantError ? e.errorType : null),
        {
          perAttemptMs: timeoutMs,
          totalBudgetMs: VARIANT_TOTAL_BUDGET_MS,
          minAttemptMs: VARIANT_MIN_ATTEMPT_MS,
          onRetry: logRetry("ai-variant"),
          ...cfg.retry,
        },
      );
      if (out.error === undefined) return out.value as VariantResult;
      if (out.exhausted) {
        const last = out.error instanceof VariantError ? out.error.errorType : "unknown";
        throw new VariantError("ai_busy", `attempts_${out.attempts}_last_${last}`);
      }
      throw out.error;
    },
  };
}

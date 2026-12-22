// Google Gemini adapter (Round 1A: the only supported provider/model).
// API key: passed in by the caller (read from a server-side secret), sent ONLY in the
// x-goog-api-key header — never in the URL, never logged, never returned.
// Transient failures (overload, quota, network, timeout) are retried automatically up to
// 3 attempts within a fixed time budget (retry.ts). If every attempt fails => "ai_busy".
import { AiReviewError } from "./errors.ts";
import type { ReviewPayload } from "./context.ts";
import { buildPrompt, newBoundary } from "./prompt.ts";
import { enforceAiUseSeparation, RESULT_JSON_SCHEMA, validateResult } from "./schema.ts";
import type { ReviewResult } from "./schema.ts";
import type { ReviewProvider } from "./provider.ts";
import { logRetry, runWithRetry } from "./retry.ts";
import type { RetryConfig } from "./retry.ts";

export const GEMINI_PROVIDER = "google";
export const GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_TIMEOUT_MS = 20_000; // one attempt (approved: 20 seconds)
export const DEFAULT_TOTAL_BUDGET_MS = 50_000; // all attempts + waits; client waits 60s
export const DEFAULT_MIN_ATTEMPT_MS = 8_000;
const BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

export interface GeminiConfig {
  apiKey: string;
  model?: string;
  timeoutMs?: number; // per attempt
  fetchImpl?: typeof fetch;
  makeBoundary?: () => string;
  retry?: Partial<RetryConfig>; // tests: { maxAttempts: 1 } disables retries
}

export function buildGeminiRequestBody(payload: ReviewPayload, boundary: string) {
  const { system, user } = buildPrompt(payload, boundary);
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 8192,
      responseMimeType: "application/json",
      responseJsonSchema: RESULT_JSON_SCHEMA,
    },
  };
}

// HTTP status / Google status => our error type. Body text is never propagated.
export function classifyHttpFailure(status: number, googleStatus: string | undefined): AiReviewError {
  const gs = (googleStatus ?? "").toUpperCase();
  if (status === 429 || gs === "RESOURCE_EXHAUSTED") return new AiReviewError("quota_exceeded", `http_${status}`);
  if (status === 503 || status === 504 || gs === "UNAVAILABLE" || gs === "DEADLINE_EXCEEDED") {
    return new AiReviewError("server_overload", `http_${status}`);
  }
  if (status === 500 || status === 502) return new AiReviewError("server_overload", `http_${status}`);
  // 400/401/403/404: bad key, model not available, request rejected => configuration-ish, not the teacher's fault
  return new AiReviewError("provider_error", `http_${status}`);
}

export function createGeminiAdapter(cfg: GeminiConfig): ReviewProvider {
  const model = cfg.model ?? GEMINI_MODEL;
  const timeoutMs = cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const doFetch = cfg.fetchImpl ?? fetch;
  const makeBoundary = cfg.makeBoundary ?? newBoundary;

  async function callOnce(body: unknown, attemptTimeoutMs: number): Promise<ReviewResult> {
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
        if (ctrl.signal.aborted || (e as Error)?.name === "AbortError" || (e as Error)?.name === "TimeoutError") {
          throw new AiReviewError("timeout", "aborted");
        }
        throw new AiReviewError("no_connection", "fetch_failed");
      }

      // deno-lint-ignore no-explicit-any
      let json: any;
      try {
        json = await res.json();
      } catch {
        if (ctrl.signal.aborted) throw new AiReviewError("timeout", "aborted_body");
        if (!res.ok) throw classifyHttpFailure(res.status, undefined);
        throw new AiReviewError("invalid_output", "response_not_json");
      }

      if (!res.ok) throw classifyHttpFailure(res.status, json?.error?.status);

      if (json?.promptFeedback?.blockReason) throw new AiReviewError("invalid_output", "blocked");
      const cand = json?.candidates?.[0];
      if (!cand || (cand.finishReason && cand.finishReason !== "STOP")) {
        throw new AiReviewError("invalid_output", "no_complete_candidate");
      }
      // deno-lint-ignore no-explicit-any
      const text = (cand.content?.parts ?? []).map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("");
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new AiReviewError("invalid_output", "not_json");
      }
      return enforceAiUseSeparation(validateResult(parsed));
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    provider: GEMINI_PROVIDER,
    model,
    async reviewAnswer(input: ReviewPayload): Promise<ReviewResult> {
      const body = buildGeminiRequestBody(input, makeBoundary());
      const out = await runWithRetry(
        (t) => callOnce(body, t),
        (e) => (e instanceof AiReviewError ? e.errorType : null),
        {
          perAttemptMs: timeoutMs,
          totalBudgetMs: DEFAULT_TOTAL_BUDGET_MS,
          minAttemptMs: DEFAULT_MIN_ATTEMPT_MS,
          onRetry: logRetry("ai-review"),
          ...cfg.retry,
        },
      );
      if (out.error === undefined) return out.value as ReviewResult;
      if (out.exhausted) {
        const last = out.error instanceof AiReviewError ? out.error.errorType : "unknown";
        throw new AiReviewError("ai_busy", `attempts_${out.attempts}_last_${last}`);
      }
      throw out.error;
    },
  };
}

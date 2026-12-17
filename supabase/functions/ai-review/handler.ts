// ai-review request handler. Dependency-injected so it is testable without Deno/Supabase/Gemini.
//
// Contract: POST { "submission_id": "<uuid>" }  — nothing else is accepted.
// AI PROPOSES, TEACHER DECIDES: this function only reads data, calls the provider and
// (best-effort) records an audit row. It never writes feedback, never releases, never
// returns anything for revision, never notifies.
import { AiReviewError, CLIENT_MESSAGE, HTTP_STATUS, runStatusFor } from "./errors.ts";
import type { ErrorType } from "./errors.ts";
import { assemblePayload, inputHash } from "./context.ts";
import type { CallerInfo, RawSubmission } from "./context.ts";
import type { ReviewProvider } from "./provider.ts";
import { PROMPT_VERSION } from "./prompt.ts";
import type { ReviewResult } from "./schema.ts";

export interface AuthedUser {
  id: string;
  email: string | null;
}

export interface RunRecord {
  teacher_id: string;
  submission_id: string;
  provider: string;
  model: string;
  prompt_version: string;
  input_hash: string;
  status: "ok" | "error" | "timeout" | "quota_exceeded" | "invalid_output";
  latency_ms: number;
  structured_result: ReviewResult | null;
  error_message: string | null;
}

// All data access. The real implementation (store.ts) reads with the CALLER's JWT (RLS),
// and uses the service role ONLY inside recordRun.
export interface Store {
  authenticate(authHeader: string): Promise<AuthedUser | null>;
  getProfile(userId: string): Promise<{ role: string | null; full_name: string | null } | null>;
  loadSubmission(submissionId: string): Promise<RawSubmission | null>;
  recordRun(run: RunRecord): Promise<string | null>; // returns run id
}

export interface HandlerDeps {
  allowedOrigins: string[];
  store: Store | null; // null => server misconfigured (missing Supabase env)
  getProvider: () => ReviewProvider | null; // null => AI key not configured
  now?: () => number;
  log?: (entry: Record<string, unknown>) => void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 2048;

function cors(origin: string | null, allowed: string[]) {
  return {
    "Access-Control-Allow-Origin": origin && allowed.includes(origin) ? origin : "",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export async function handleRequest(req: Request, deps: HandlerDeps): Promise<Response> {
  const origin = req.headers.get("Origin");
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? ((e) => console.log(JSON.stringify(e)));

  const send = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors(origin, deps.allowedOrigins), "Content-Type": "application/json" } });
  const fail = (t: ErrorType) => send({ status: "error", error_type: t, message: CLIENT_MESSAGE[t] }, HTTP_STATUS[t]);

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin, deps.allowedOrigins) });
  if (req.method !== "POST") return send({ status: "error", error_type: "bad_request", message: CLIENT_MESSAGE.bad_request }, 405);
  if (!deps.store) return fail("server_misconfigured");
  const store = deps.store;

  // 1. Authentication: identity comes from the JWT only.
  const user = await store.authenticate(req.headers.get("Authorization") ?? "").catch(() => null);
  if (!user) return fail("unauthorized");

  // 2. Teacher role, read from the database (not from the token).
  const profile = await store.getProfile(user.id).catch(() => null);
  if (!profile || profile.role !== "teacher") return fail("forbidden");

  // 3. Input: exactly { submission_id }.
  let submissionId = "";
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return fail("bad_request");
    const body = JSON.parse(text);
    const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
    if (keys.length !== 1 || keys[0] !== "submission_id" || typeof body.submission_id !== "string" || !UUID_RE.test(body.submission_id)) {
      return fail("bad_request");
    }
    submissionId = body.submission_id;
  } catch {
    return fail("bad_request");
  }

  // 4. Context + ownership. Loaded under the teacher's own JWT (RLS) and then checked again
  //    explicitly. Missing and not-owned are indistinguishable to the client (404).
  let raw: RawSubmission | null;
  try {
    raw = await store.loadSubmission(submissionId);
  } catch {
    log({ event: "ai_review", submission_id: submissionId, status: "error", error_type: "internal_error", stage: "load" });
    return fail("internal_error");
  }
  if (!raw) return fail("not_found");
  if (raw.owner_id !== user.id) {
    log({ event: "ai_review", submission_id: submissionId, status: "error", error_type: "not_found", stage: "ownership_mismatch" });
    return fail("not_found");
  }

  const provider = deps.getProvider();
  if (!provider) {
    log({ event: "ai_review", submission_id: submissionId, status: "error", error_type: "server_misconfigured", stage: "no_provider_key" });
    return fail("server_misconfigured");
  }

  const caller: CallerInfo = { user_id: user.id, full_name: profile.full_name ?? null, email: user.email };
  const started = now();
  let hash = "";
  let outcome: { result: ReviewResult } | { error: AiReviewError };
  try {
    const payload = assemblePayload(raw, caller); // may throw missing_context / internal_error (PII gate)
    hash = await inputHash(payload, PROMPT_VERSION, provider.model);
    outcome = { result: await provider.reviewAnswer(payload) };
  } catch (e) {
    outcome = { error: e instanceof AiReviewError ? e : new AiReviewError("internal_error", "unexpected") };
  }
  const latency = Math.max(0, now() - started);

  // 5. Audit row (best effort: a failure here never blocks or alters the teacher's flow).
  //    Requests that never reached the provider stage (no hash) are not recorded.
  let runId: string | null = null;
  if (hash) {
    const base = {
      teacher_id: user.id,
      submission_id: submissionId,
      provider: provider.provider,
      model: provider.model,
      prompt_version: PROMPT_VERSION,
      input_hash: hash,
      latency_ms: latency,
    };
    const run: RunRecord = "result" in outcome
      ? { ...base, status: "ok", structured_result: outcome.result, error_message: null }
      : { ...base, status: runStatusFor(outcome.error.errorType), structured_result: null, error_message: outcome.error.errorType };
    try {
      runId = await store.recordRun(run);
    } catch {
      log({ event: "ai_review", submission_id: submissionId, stage: "record_run_failed" });
    }
  }

  if ("error" in outcome) {
    const t = outcome.error.errorType;
    log({ event: "ai_review", submission_id: submissionId, status: "error", error_type: t, latency_ms: latency });
    return fail(t);
  }
  log({ event: "ai_review", submission_id: submissionId, status: "ok", latency_ms: latency });
  return send({ status: "ok", run_id: runId, result: outcome.result }, 200);
}

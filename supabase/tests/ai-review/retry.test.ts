// Automatic retry of Gemini calls: up to 3 attempts on transient errors, then "ai_busy".
import { test } from "node:test";
import assert from "node:assert/strict";
import { createGeminiAdapter, DEFAULT_TIMEOUT_MS, DEFAULT_TOTAL_BUDGET_MS } from "../../functions/ai-review/geminiAdapter.ts";
import { assemblePayload } from "../../functions/ai-review/context.ts";
import { handleRequest } from "../../functions/ai-review/handler.ts";
import { AI_BUSY_MESSAGE, AiReviewError } from "../../functions/ai-review/errors.ts";
import { RETRYABLE_TYPES, runWithRetry } from "../../functions/ai-review/retry.ts";
import { GOOD_RESULT, SUBMISSION_ID, TEACHER_EMAIL, TEACHER_ID, TEACHER_NAME, geminiOk, harness, post, rawSubmission } from "./helpers.ts";

const KEY = "AIza-TEST-KEY-do-not-leak";
const payload = () => assemblePayload(rawSubmission(), { user_id: TEACHER_ID, full_name: TEACHER_NAME, email: TEACHER_EMAIL });
const errBody = (status: number, gs: string) => new Response(JSON.stringify({ error: { status: gs, message: `busy ${KEY}` } }), { status });

// Scripted fetch: each call takes the next step. A step is a Response factory or "throw" (network failure).
function scripted(steps: (() => Response | "throw")[]) {
  let i = 0;
  const fetchImpl = (async () => {
    const step = steps[Math.min(i, steps.length - 1)]();
    i++;
    if (step === "throw") throw new TypeError("fetch failed");
    return step;
  }) as unknown as typeof fetch;
  return { fetchImpl, count: () => i };
}

function adapter(fetchImpl: typeof fetch, extra: Record<string, unknown> = {}) {
  const slept: number[] = [];
  const retried: Record<string, unknown>[] = [];
  const a = createGeminiAdapter({
    apiKey: KEY, fetchImpl, makeBoundary: () => "B1",
    retry: { sleep: async (ms: number) => { slept.push(ms); }, random: () => 0, onRetry: (i) => retried.push(i), ...extra },
  });
  return { a, slept, retried };
}

test("R1. overload once, then success: result returned after 2 attempts", async () => {
  const s = scripted([() => errBody(503, "UNAVAILABLE"), () => geminiOk(GOOD_RESULT)]);
  const { a, slept, retried } = adapter(s.fetchImpl);
  assert.deepEqual(await a.reviewAnswer(payload()), GOOD_RESULT);
  assert.equal(s.count(), 2);
  assert.deepEqual(slept, [1000]);
  assert.deepEqual(retried, [{ attempt: 1, error_type: "server_overload", delay_ms: 1000 }]);
});

test("R2. two failures of different transient kinds, success on the 3rd attempt", async () => {
  const s = scripted([() => errBody(429, "RESOURCE_EXHAUSTED"), () => "throw", () => geminiOk(GOOD_RESULT)]);
  const { a, slept } = adapter(s.fetchImpl);
  assert.deepEqual(await a.reviewAnswer(payload()), GOOD_RESULT);
  assert.equal(s.count(), 3);
  assert.deepEqual(slept, [1000, 3000]);
});

test("R3. three overloads -> ai_busy (never a 4th attempt), no key in the error", async () => {
  const s = scripted([() => errBody(503, "UNAVAILABLE")]);
  const { a } = adapter(s.fetchImpl);
  await assert.rejects(a.reviewAnswer(payload()), (e: any) => e.errorType === "ai_busy" && !e.message.includes(KEY));
  assert.equal(s.count(), 3);
});

test("R4. every transient kind is retried; mixed failures still end as ai_busy", async () => {
  assert.deepEqual([...RETRYABLE_TYPES].sort(), ["no_connection", "quota_exceeded", "server_overload", "timeout"]);
  for (const steps of [
    [() => errBody(429, "RESOURCE_EXHAUSTED")],
    [() => "throw" as const],
    [() => new Response("gateway", { status: 502 })],
    [() => errBody(500, "INTERNAL"), () => "throw" as const, () => errBody(504, "DEADLINE_EXCEEDED")],
  ]) {
    const s = scripted(steps as any);
    const { a } = adapter(s.fetchImpl);
    await assert.rejects(a.reviewAnswer(payload()), (e: any) => e.errorType === "ai_busy");
    assert.equal(s.count(), 3);
  }
});

test("R5. configuration errors and bad output are NOT retried", async () => {
  for (const [mk, type] of [
    [() => errBody(400, "INVALID_ARGUMENT"), "provider_error"],
    [() => errBody(403, "PERMISSION_DENIED"), "provider_error"],
    [() => errBody(404, "NOT_FOUND"), "provider_error"],
    [() => geminiOk("not json"), "invalid_output"],
    [() => geminiOk({ ...GOOD_RESULT, proposed_verdict: "wow" }), "invalid_output"],
  ] as const) {
    const s = scripted([mk as any]);
    const { a, slept } = adapter(s.fetchImpl);
    await assert.rejects(a.reviewAnswer(payload()), (e: any) => e.errorType === type);
    assert.equal(s.count(), 1, type);
    assert.deepEqual(slept, []);
  }
});

test("R6. a transient failure followed by a config error reports the config error", async () => {
  const s = scripted([() => errBody(503, "UNAVAILABLE"), () => errBody(400, "INVALID_ARGUMENT")]);
  const { a } = adapter(s.fetchImpl);
  await assert.rejects(a.reviewAnswer(payload()), (e: any) => e.errorType === "provider_error");
  assert.equal(s.count(), 2);
});

test("R7. maxAttempts 1 keeps the original error type (no ai_busy for a single attempt)", async () => {
  const s = scripted([() => errBody(503, "UNAVAILABLE")]);
  const { a } = adapter(s.fetchImpl, { maxAttempts: 1 });
  await assert.rejects(a.reviewAnswer(payload()), (e: any) => e.errorType === "server_overload");
  assert.equal(s.count(), 1);
});

test("R8. time budget: slow timeouts stop early so the whole call fits the budget", async () => {
  // fake clock: every attempt times out after its full timeout
  let clock = 0;
  const timeouts: number[] = [];
  const out = await runWithRetry(
    async (t) => { timeouts.push(t); clock += t; throw new AiReviewError("timeout"); },
    (e) => (e as AiReviewError).errorType,
    { perAttemptMs: DEFAULT_TIMEOUT_MS, totalBudgetMs: DEFAULT_TOTAL_BUDGET_MS, minAttemptMs: 8_000, now: () => clock, sleep: async (ms) => { clock += ms; }, random: () => 0 },
  );
  assert.deepEqual(timeouts, [20_000, 20_000]); // a 3rd 20s attempt would not fit in 50s
  assert.equal(out.attempts, 2);
  assert.equal(out.exhausted, true);
  assert.ok(clock <= DEFAULT_TOTAL_BUDGET_MS);
});

test("R9. the last attempt is shortened to the remaining budget", async () => {
  let clock = 0;
  const timeouts: number[] = [];
  await runWithRetry(
    async (t) => { timeouts.push(t); clock += 15_000; throw new AiReviewError("server_overload"); },
    (e) => (e as AiReviewError).errorType,
    { perAttemptMs: 20_000, totalBudgetMs: 50_000, minAttemptMs: 8_000, now: () => clock, sleep: async (ms) => { clock += ms; }, random: () => 0 },
  );
  // attempt 1 at 0s (20s), attempt 2 at 16s (20s), attempt 3 at 34s: only 16s left
  assert.deepEqual(timeouts, [20_000, 20_000, 16_000]);
});

test("R10. jitter is added to the wait and stays small", async () => {
  const slept: number[] = [];
  await runWithRetry(
    async () => { throw new AiReviewError("server_overload"); },
    (e) => (e as AiReviewError).errorType,
    { perAttemptMs: 1000, totalBudgetMs: 60_000, sleep: async (ms) => { slept.push(ms); }, random: () => 0.5, jitterMs: 400 },
  );
  assert.deepEqual(slept, [1200, 3200]);
});

test("R11. ai_busy through the handler: 503, clear Hebrew message, audit row error/ai_busy, no key leak", async () => {
  const h = harness();
  const s = scripted([() => errBody(503, "UNAVAILABLE")]);
  h.deps.getProvider = () => adapter(s.fetchImpl).a;
  const res = await handleRequest(post({ submission_id: SUBMISSION_ID }), h.deps);
  const text = await res.text();
  assert.equal(res.status, 503);
  assert.deepEqual(JSON.parse(text), { status: "error", error_type: "ai_busy", message: AI_BUSY_MESSAGE });
  assert.ok(!text.includes(KEY));
  assert.equal(h.runs.length, 1);
  assert.equal(h.runs[0].status, "error");
  assert.equal(h.runs[0].error_message, "ai_busy");
  assert.ok(!JSON.stringify(h.logs).includes(KEY));
});

test("R12. the ai_busy message says Gemini is busy, that we retried, and to try again later", () => {
  assert.equal(AI_BUSY_MESSAGE, "שירות ה-AI (Gemini) עמוס כרגע. ניסינו שוב אוטומטית ולא הצלחנו. אפשר לנסות שוב בעוד כמה דקות, או להמשיך לבדוק ידנית.");
});

test("R13. default retry log line holds no key and no content", async () => {
  const lines: string[] = [];
  const orig = console.log;
  console.log = (s: string) => { lines.push(String(s)); };
  try {
    const s = scripted([() => errBody(503, "UNAVAILABLE"), () => geminiOk(GOOD_RESULT)]);
    const a = createGeminiAdapter({ apiKey: KEY, fetchImpl: s.fetchImpl, retry: { sleep: async () => {} } });
    await a.reviewAnswer(payload());
  } finally {
    console.log = orig;
  }
  assert.equal(lines.length, 1);
  const entry = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(entry).sort(), ["attempt", "delay_ms", "error_type", "event", "function"]);
  assert.equal(entry.event, "gemini_retry");
  assert.ok(!lines[0].includes(KEY) && !lines[0].includes("sum"));
});

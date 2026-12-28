// Phase 6 / Round 1B — client side of the ai-review Edge Function (Round 1A, server).
//
// AI proposes, the teacher decides. This module only ASKS for a proposal. It never
// saves feedback, never changes a verdict, never releases or returns anything.
//
// Security notes:
//  * The Supabase client already holds the teacher's session; functions.invoke attaches
//    its access token itself. No JWT is read, stored or passed around here.
//  * The request body is EXACTLY { submission_id }. Question text, the student's answer,
//    names, ids, the reference solution, the prompt, the model and any key are all
//    resolved server-side from that id (Round 1A) — the client cannot inject context.
//  * Only the fields the UI needs are kept from the response; `confidence` is dropped on
//    purpose (it is not calibrated and must not drive anything — decision 135).

export const AI_REVIEW_FUNCTION = 'ai-review';
// The server gives each AI attempt 20s and retries transient failures (overload, quota,
// network, timeout) up to 3 attempts within 50s, then answers "ai_busy". The browser waits a
// little longer so the server's own error contract normally arrives first.
export const CLIENT_TIMEOUT_MS = 60_000;

export const VERDICTS = ['correct', 'partial', 'needs_fix', 'incorrect'];
export const AI_USE_LEVELS = ['low', 'medium', 'high'];

// Teacher-only estimate of possible AI use (prompt v3). Older results (v2) have no such fields: null, no badge.
// A malformed estimate is dropped on its own — it never invalidates the rest of the proposal.
export function pickAiUse(r) {
  if (!AI_USE_LEVELS.includes(r?.ai_use_likelihood)) return null;
  const signals = Array.isArray(r.ai_use_signals) ? r.ai_use_signals.filter((x) => typeof x === 'string' && x.trim() !== '') : [];
  return { level: r.ai_use_likelihood, signals };
}
export const KNOWN_ERRORS = [
  'unauthorized', 'forbidden', 'bad_request', 'not_found', 'missing_context', 'timeout',
  'quota_exceeded', 'server_overload', 'no_connection', 'ai_busy', 'invalid_output', 'provider_error',
  'server_misconfigured', 'internal_error',
];

export const buildAiReviewBody = (submissionId) => ({ submission_id: submissionId });

const fail = (errorType) => ({ ok: false, errorType });

// Keeps only what the UI shows. Anything malformed => invalid_output (never a partial card).
export function pickResult(r) {
  if (!r || typeof r !== 'object') return null;
  if (!VERDICTS.includes(r.proposed_verdict)) return null;
  if (typeof r.teacher_analysis !== 'string' || typeof r.proposed_student_feedback !== 'string') return null;
  if (typeof r.recommend_return_for_revision !== 'boolean' || typeof r.needs_teacher_attention !== 'boolean') return null;
  if (!Array.isArray(r.warnings) || r.warnings.some((w) => typeof w !== 'string')) return null;
  return {
    proposedVerdict: r.proposed_verdict,
    teacherAnalysis: r.teacher_analysis,
    proposedStudentFeedback: r.proposed_student_feedback,
    recommendReturn: r.recommend_return_for_revision,
    returnReason: typeof r.return_for_revision_reason === 'string' ? r.return_for_revision_reason : '',
    needsAttention: r.needs_teacher_attention,
    warnings: r.warnings,
    aiUse: pickAiUse(r),
  };
}

async function errorTypeOf(error, signal) {
  if (signal.aborted) return 'timeout';
  try {
    const body = await error.context?.json?.();
    if (body && KNOWN_ERRORS.includes(body.error_type)) return body.error_type;
  } catch { /* non-JSON body */ }
  const status = error.context?.status;
  if (status === 401) return 'unauthorized'; // e.g. the platform rejected an expired token
  if (status === 403) return 'forbidden';
  if (error.name === 'FunctionsFetchError' || error.name === 'FunctionsRelayError') return 'no_connection';
  return 'internal_error';
}

// client: a Supabase client (injected so it can be tested). One explicit request, one submission.
export async function requestAiReview(client, submissionId, { timeoutMs = CLIENT_TIMEOUT_MS } = {}) {
  if (!client) return fail('no_connection');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const { data, error } = await client.functions.invoke(AI_REVIEW_FUNCTION, {
      body: buildAiReviewBody(submissionId),
      signal: ctrl.signal,
    });
    if (error) return fail(await errorTypeOf(error, ctrl.signal));
    const result = data?.status === 'ok' ? pickResult(data.result) : null;
    if (!result) return fail('invalid_output');
    return { ok: true, runId: data.run_id ?? null, result };
  } catch {
    return fail(ctrl.signal.aborted ? 'timeout' : 'no_connection');
  } finally {
    clearTimeout(timer);
  }
}

// ---- per-submission memory (session only) -------------------------------------------
// FeedbackForm remounts when the teacher switches question. Keeping a finished proposal in
// memory means navigating away and back does not force a second request (free-tier quota).
// It is NOT persisted anywhere and is never written to the feedback draft.
const finished = new Map();
const inflight = new Map();

const listeners = new Set();
const emit = (key) => listeners.forEach((fn) => { try { fn(key); } catch { /* a listener never breaks the run */ } });

export const getCachedAiReview = (submissionId) => finished.get(submissionId) ?? null;
export const getInflightAiReview = (submissionId) => inflight.get(submissionId) ?? null;

// Notified with a submission id when its request starts or ends, and with "batch:<key>" when a batch changes.
export function subscribeAiReview(fn) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

// Starts a request unless one is already running for this submission (double-click guard).
export function startAiReview(client, submissionId, opts) {
  const running = inflight.get(submissionId);
  if (running) return running;
  const p = requestAiReview(client, submissionId, opts)
    .then((r) => { if (r.ok) finished.set(submissionId, r); return r; })
    .finally(() => { inflight.delete(submissionId); emit(submissionId); });
  inflight.set(submissionId, p);
  emit(submissionId);
  return p;
}

// Proposals already made (ai_runs rows the teacher can read: own runs, own submissions — RLS).
// rows: { submission_id, structured_result, created_at }, any order. The newest valid row per
// submission is kept in memory so the card shows it at once. Nothing is written anywhere.
export function primeAiReviews(rows) {
  const sorted = [...(rows ?? [])].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  let added = 0;
  for (const row of sorted) {
    if (!row?.submission_id || finished.has(row.submission_id)) continue;
    const result = pickResult(row.structured_result);
    if (!result) continue;
    finished.set(row.submission_id, { ok: true, runId: row.id ?? null, result });
    added++;
  }
  return added;
}

// ---- batch: a proposal for every answer that waits for the teacher ------------------
// One click asks for a proposal for each submission that has none yet, two at a time, and keeps
// trying while some are missing: when Gemini is busy (or the quota / network fails) the batch
// pauses for a while and tries again, up to a limit per answer. It ONLY fills the same in-memory
// proposals the card shows (and the server's ai_runs audit rows). It never saves feedback,
// never changes a verdict, never releases or returns anything.
export const BATCH_CONCURRENCY = 2;
export const BATCH_COOLDOWN_MS = [15_000, 30_000, 60_000];
export const BATCH_MAX_TRANSIENT = 10; // per answer; each request already retries 3 times on the server
export const BATCH_MAX_INVALID = 3;
export const TRANSIENT_ERRORS = ['ai_busy', 'server_overload', 'quota_exceeded', 'timeout', 'no_connection', 'internal_error', 'provider_error'];
export const FATAL_ERRORS = ['unauthorized', 'forbidden', 'server_misconfigured'];

const batches = new Map(); // key -> { state, ctl }
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const getAiBatch = (key) => batches.get(key)?.state ?? null;

export function stopAiBatch(key) {
  const b = batches.get(key);
  if (!b || !b.state.running) return;
  b.ctl.stop = true;
  b.state = { ...b.state, running: false, waiting: false, stopped: true };
  emit(`batch:${key}`);
}

// key: usually the assignment id. ids: submission ids to cover. Returns a promise of the final state.
export function startAiBatch(client, key, ids, {
  concurrency = BATCH_CONCURRENCY, cooldownMs = BATCH_COOLDOWN_MS, maxTransient = BATCH_MAX_TRANSIENT,
  maxInvalid = BATCH_MAX_INVALID, sleep = realSleep, now = () => Date.now(), requestOpts,
} = {}) {
  const current = batches.get(key);
  if (current?.state.running) return current.promise;
  const all = [...new Set(ids)];
  const queue = all.filter((id) => !finished.has(id));
  const transient = new Map();
  const invalid = new Map();
  const failed = new Map(); // id -> errorType (given up)
  const ctl = { stop: false };
  let streak = 0;
  let pauseUntil = 0;

  const b = { ctl, state: null, promise: null };
  const update = (extra = {}) => {
    if (ctl.stop && !extra.final) return;
    b.state = {
      total: all.length, ok: all.filter((id) => finished.has(id)).length, failed: failed.size,
      failedIds: [...failed.keys()], running: true, waiting: pauseUntil > now(), stopped: false, fatal: null,
      ...(b.state ? { fatal: b.state.fatal } : {}), ...extra,
    };
    delete b.state.final;
    emit(`batch:${key}`);
  };

  async function worker() {
    while (!ctl.stop && queue.length) {
      const wait = pauseUntil - now();
      if (wait > 0) {
        update({ waiting: true });
        await sleep(wait);
        continue;
      }
      const id = queue.shift();
      if (finished.has(id)) { update(); continue; }
      const r = await startAiReview(client, id, requestOpts);
      if (ctl.stop) return;
      if (r.ok) { streak = 0; update(); continue; }
      const t = r.errorType;
      if (FATAL_ERRORS.includes(t)) {
        ctl.stop = true;
        update({ final: true, running: false, waiting: false, fatal: t });
        return;
      }
      if (t === 'invalid_output') {
        const n = (invalid.get(id) ?? 0) + 1;
        invalid.set(id, n);
        if (n < maxInvalid) queue.push(id); else failed.set(id, t);
      } else if (TRANSIENT_ERRORS.includes(t)) {
        const n = (transient.get(id) ?? 0) + 1;
        transient.set(id, n);
        if (n >= maxTransient) failed.set(id, t);
        else {
          queue.push(id);
          streak++;
          pauseUntil = now() + cooldownMs[Math.min(streak - 1, cooldownMs.length - 1)];
        }
      } else {
        failed.set(id, t); // missing_context, not_found, bad_request: trying again will not help
      }
      update();
    }
  }

  batches.set(key, b);
  update();
  b.promise = Promise.all(new Array(Math.max(1, concurrency)).fill(0).map(() => worker())).then(() => {
    if (!ctl.stop) update({ final: true, running: false, waiting: false });
    return b.state;
  });
  return b.promise;
}

export function resetAiReviewMemory() {
  for (const b of batches.values()) b.ctl.stop = true;
  finished.clear(); inflight.clear(); batches.clear();
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAiBatch, getCachedAiReview, primeAiReviews, resetAiReviewMemory, startAiBatch, stopAiBatch, subscribeAiReview,
} from '../aiReviewClient';

const result = {
  proposed_verdict: 'correct', teacher_analysis: 'ניתוח', proposed_student_feedback: 'משוב',
  recommend_return_for_revision: false, return_for_revision_reason: '', needs_teacher_attention: false, warnings: [],
};
const ok = { data: { status: 'ok', run_id: 'r', result }, error: null };
const busy = { data: null, error: { name: 'FunctionsHttpError', context: { status: 503, json: async () => ({ error_type: 'ai_busy' }) } } };
const errOf = (t, status = 400) => ({ data: null, error: { name: 'FunctionsHttpError', context: { status, json: async () => ({ error_type: t }) } } });
// invoke(name, { body }) answers from a per-id script; the last entry repeats.
function client(script) {
  const seen = new Map();
  return { functions: { invoke: vi.fn(async (_n, { body }) => {
    const list = script[body.submission_id] ?? [ok];
    const i = seen.get(body.submission_id) ?? 0;
    seen.set(body.submission_id, i + 1);
    return list[Math.min(i, list.length - 1)];
  }) } };
}
const fast = { sleep: async () => {}, cooldownMs: [1, 1, 1] };

beforeEach(() => resetAiReviewMemory());

describe('batch: a proposal for every waiting answer', () => {
  it('runs every answer once and ends with all of them ready', async () => {
    const c = client({});
    const s = await startAiBatch(c, 'A', ['s1', 's2', 's3'], fast);
    expect(c.functions.invoke).toHaveBeenCalledTimes(3);
    expect(s).toMatchObject({ total: 3, ok: 3, failed: 0, running: false });
    expect(getCachedAiReview('s2')?.result.proposedVerdict).toBe('correct');
  });

  it('skips answers that already have a proposal (no second request)', async () => {
    primeAiReviews([{ submission_id: 's1', structured_result: result, created_at: '2026-12-28T10:00:00Z' }]);
    const c = client({});
    const s = await startAiBatch(c, 'A', ['s1', 's2'], fast);
    expect(c.functions.invoke).toHaveBeenCalledTimes(1);
    expect(c.functions.invoke.mock.calls[0][1].body).toEqual({ submission_id: 's2' });
    expect(s.ok).toBe(2);
  });

  it('keeps trying while Gemini is busy, pausing between rounds, until every answer has a proposal', async () => {
    const sleep = vi.fn(async () => {});
    const c = client({ s1: [busy, busy, ok], s2: [ok] });
    const s = await startAiBatch(c, 'A', ['s1', 's2'], { ...fast, sleep });
    expect(s).toMatchObject({ ok: 2, failed: 0 });
    expect(c.functions.invoke.mock.calls.filter((x) => x[1].body.submission_id === 's1')).toHaveLength(3);
    expect(sleep).toHaveBeenCalled();
  });

  it('gives up on one answer only after the per-answer limit, and reports it', async () => {
    const c = client({ s1: [busy], s2: [ok] });
    const s = await startAiBatch(c, 'A', ['s1', 's2'], { ...fast, maxTransient: 4 });
    expect(c.functions.invoke.mock.calls.filter((x) => x[1].body.submission_id === 's1')).toHaveLength(4);
    expect(s).toMatchObject({ ok: 1, failed: 1, failedIds: ['s1'], running: false });
  });

  it('does not retry an answer that cannot be analysed (missing context)', async () => {
    const c = client({ s1: [errOf('missing_context', 422)] });
    const s = await startAiBatch(c, 'A', ['s1'], fast);
    expect(c.functions.invoke).toHaveBeenCalledTimes(1);
    expect(s).toMatchObject({ ok: 0, failed: 1 });
  });

  it('stops the whole batch when the teacher is not authorised', async () => {
    const c = client({ s1: [errOf('unauthorized', 401)] });
    const s = await startAiBatch(c, 'A', ['s1', 's2', 's3'], { ...fast, concurrency: 1 });
    expect(c.functions.invoke).toHaveBeenCalledTimes(1);
    expect(s).toMatchObject({ fatal: 'unauthorized', running: false });
  });

  it('stop() ends it: no further requests start, the state says stopped', async () => {
    let release;
    const c = { functions: { invoke: vi.fn(() => new Promise((r) => { release = () => r(ok); })) } };
    const p = startAiBatch(c, 'A', ['s1', 's2', 's3'], { ...fast, concurrency: 1 });
    await Promise.resolve();
    stopAiBatch('A');
    expect(getAiBatch('A')).toMatchObject({ running: false, stopped: true });
    release();
    await p;
    expect(c.functions.invoke).toHaveBeenCalledTimes(1);
  });

  it('a second click while running does not start a second batch', async () => {
    const c = client({});
    const a = startAiBatch(c, 'A', ['s1', 's2'], fast);
    const b = startAiBatch(c, 'A', ['s1', 's2'], fast);
    expect(b).toBe(a);
    await a;
    expect(c.functions.invoke).toHaveBeenCalledTimes(2);
  });

  it('tells listeners about each answer and the batch', async () => {
    const seen = [];
    const off = subscribeAiReview((k) => seen.push(k));
    await startAiBatch(client({}), 'A', ['s1'], fast);
    off();
    expect(seen).toContain('s1');
    expect(seen).toContain('batch:A');
  });
});

describe('proposals made earlier come back after a reload', () => {
  it('keeps the newest valid row per answer and ignores broken ones', () => {
    const added = primeAiReviews([
      { submission_id: 's1', structured_result: { ...result, proposed_verdict: 'partial' }, created_at: '2026-12-28T09:00:00Z' },
      { submission_id: 's1', structured_result: result, created_at: '2026-12-28T10:00:00Z' },
      { submission_id: 's2', structured_result: { nope: true }, created_at: '2026-12-28T10:00:00Z' },
    ]);
    expect(added).toBe(1);
    expect(getCachedAiReview('s1').result.proposedVerdict).toBe('correct');
    expect(getCachedAiReview('s2')).toBe(null);
  });
});

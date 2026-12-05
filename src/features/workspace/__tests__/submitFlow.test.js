import { describe, expect, it, vi } from 'vitest';
import { submitQuestions } from '../submitFlow';

const ok = async () => ({ data: { ok: true }, error: null });
describe('submitQuestions', () => {
  it('flushes each question before submitting it, in order', async () => {
    const calls = [];
    const failed = await submitQuestions(['a', 'b'], {
      flush: async (id) => { calls.push(`flush:${id}`); return true; },
      submit: async (id) => { calls.push(`submit:${id}`); return ok(); },
      onSubmitted: (id) => calls.push(`done:${id}`),
    });
    expect(failed).toEqual([]);
    expect(calls).toEqual(['flush:a', 'submit:a', 'done:a', 'flush:b', 'submit:b', 'done:b']);
  });
  it('does NOT submit a question whose latest text could not be saved (no stale draft goes to the teacher)', async () => {
    const submit = vi.fn(ok);
    const failed = await submitQuestions(['a', 'b'], { flush: async (id) => id !== 'a', submit, onSubmitted: () => {} });
    expect(failed).toEqual(['a']);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith('b');
  });
  it('nothing registered to flush (undefined) is not a failure', async () => {
    const failed = await submitQuestions(['a'], { flush: () => undefined, submit: ok, onSubmitted: () => {} });
    expect(failed).toEqual([]);
  });
  it('already_submitted counts as success; a real error or server refusal counts as failed', async () => {
    const res = { a: { data: { ok: false, reason: 'already_submitted' }, error: null }, b: { data: { ok: false, reason: 'empty' }, error: null }, c: { data: null, error: new Error('x') } };
    const done = [];
    const failed = await submitQuestions(['a', 'b', 'c'], { flush: async () => true, submit: async (id) => res[id], onSubmitted: (id) => done.push(id) });
    expect(done).toEqual(['a']);
    expect(failed).toEqual(['b', 'c']);
  });
});

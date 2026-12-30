import { beforeEach, describe, expect, it, vi } from 'vitest';

const sb = vi.hoisted(() => {
  const calls = [];
  const state = { rows: [], readError: null, rpcError: false };
  const supabase = {
    from: vi.fn((table) => ({
      select: () => ({ eq: (col, val) => { calls.push(['select', table, col, val]); return Promise.resolve({ data: state.readError ? null : state.rows, error: state.readError }); } }),
    })),
    rpc: vi.fn((name, args) => { calls.push(['rpc', name, args]); return state.rpcError ? Promise.reject(new Error('offline')) : Promise.resolve({ data: { ok: true }, error: null }); }),
  };
  return { supabase, calls, state };
});
vi.mock('../../../lib/supabaseClient', () => ({ supabase: sb.supabase }));

import { _resetLessonViewsForTests, fetchMyLessonViews, freshState, recordLessonView, viewState } from '../lessonViews';

beforeEach(() => {
  sb.calls.length = 0; sb.state.rows = []; sb.state.readError = null; sb.state.rpcError = false;
  _resetLessonViewsForTests();
});

describe('lesson views (M22)', () => {
  it('maps a row to its state', () => {
    expect(viewState(null)).toBe('new');
    expect(viewState({ completed_at: null })).toBe('opened');
    expect(viewState({ completed_at: '2026-12-30T10:00:00Z' })).toBe('done');
  });

  it('reads the student own rows', async () => {
    sb.state.rows = [{ lesson_id: 'l1', completed_at: null }, { lesson_id: 'l2', completed_at: '2026-12-30T10:00:00Z' }];
    const { data, error } = await fetchMyLessonViews('s1');
    expect(error).toBeNull();
    expect(sb.calls[0]).toEqual(['select', 'lesson_views', 'student_id', 's1']);
    expect(data.get('l1')).toBe('opened'); expect(data.get('l2')).toBe('done'); expect(data.get('l3')).toBeUndefined();
  });

  it('a read error never fails the page: what this tab reported still shows', async () => {
    sb.state.readError = { message: 'relation does not exist' };
    await recordLessonView('s1', 'l1', false);
    const { data, error } = await fetchMyLessonViews('s1');
    expect(error).toBeNull(); expect(data.get('l1')).toBe('opened');
  });

  it('reports opening and completion through the RPC', async () => {
    await recordLessonView('s1', 'l1', false); await recordLessonView('s1', 'l1', true);
    expect(sb.calls).toEqual([
      ['rpc', 'record_lesson_view', { p_lesson_id: 'l1', p_completed: false }],
      ['rpc', 'record_lesson_view', { p_lesson_id: 'l1', p_completed: true }],
    ]);
  });

  it('a failed report is swallowed and the list still shows it', async () => {
    sb.state.rpcError = true;
    await expect(recordLessonView('s1', 'l1', true)).resolves.toBeUndefined();
    const { data } = await fetchMyLessonViews('s1');
    expect(data.get('l1')).toBe('done');
  });

  it('never goes back: opening again after completion stays completed', async () => {
    sb.state.rows = [{ lesson_id: 'l1', completed_at: '2026-12-30T10:00:00Z' }];
    await recordLessonView('s1', 'l1', false);
    const { data } = await fetchMyLessonViews('s1');
    expect(data.get('l1')).toBe('done');
  });

  it('another user on the same tab does not see these marks', async () => {
    await recordLessonView('s1', 'l1', true);
    const { data } = await fetchMyLessonViews('s2');
    expect(data.get('l1')).toBeUndefined();
  });

  it('a mark changed in this tab is fresh for half a minute', async () => {
    const t0 = Date.now();
    await recordLessonView('s1', 'l1', true);
    expect(freshState('s1', 'l1', t0 + 1000)).toBe('done');
    expect(freshState('s1', 'l1', t0 + 60_000)).toBeNull();
    expect(freshState('s1', 'l2', t0)).toBeNull();
  });
});

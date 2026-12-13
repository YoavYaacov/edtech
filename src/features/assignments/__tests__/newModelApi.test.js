import { beforeEach, describe, expect, it, vi } from 'vitest';

const sb = vi.hoisted(() => {
  const calls = [];
  const state = { updateError: null, insertResult: { data: { id: 'a9' }, error: null }, rpcResult: { data: { ok: true }, error: null } };
  const supabase = {
    from: vi.fn((table) => ({
      update: (patch) => ({ eq: (col, val) => { calls.push(['update', table, patch, col, val]); return Promise.resolve({ error: state.updateError }); } }),
      insert: (row) => { calls.push(['insert', table, row]); return { select: () => ({ single: () => Promise.resolve(state.insertResult) }) }; },
    })),
    rpc: vi.fn((name, args) => { calls.push(['rpc', name, args]); return Promise.resolve(state.rpcResult); }),
  };
  return { supabase, calls, state };
});
vi.mock('../../../lib/supabaseClient', () => ({ supabase: sb.supabase }));

import { canWriteNewModel, createNewModelAssignment, resetNewModelProbe } from '../assignmentsApi';

beforeEach(() => {
  sb.calls.length = 0;
  sb.state.updateError = null;
  sb.state.insertResult = { data: { id: 'a9' }, error: null };
  sb.state.rpcResult = { data: { ok: true }, error: null };
  resetNewModelProbe();
});

describe('new model write probe', () => {
  it('targets no row, so it changes nothing', async () => {
    await canWriteNewModel();
    expect(sb.calls).toEqual([['update', 'assignments', { kind: null }, 'id', '00000000-0000-0000-0000-000000000000']]);
  });
  it('is false while the columns are not granted (permission denied)', async () => {
    sb.state.updateError = { code: '42501', message: 'permission denied for table assignments' };
    expect(await canWriteNewModel()).toBe(false);
  });
  it('is true once the update is accepted, and asks the server once per session', async () => {
    expect(await canWriteNewModel()).toBe(true);
    expect(await canWriteNewModel()).toBe(true);
    expect(sb.calls).toHaveLength(1);
  });
});

describe('createNewModelAssignment', () => {
  const cols = { kind: 'guided', response_mode: 'progress_only', due_at: null };
  it('inserts the draft with its settings and sends it to the chosen classes', async () => {
    const r = await createNewModelAssignment('t1', { courseId: 'c1', title: 'שברים', instructions: 'בהצלחה', columns: cols, classIds: ['k1', 'k2'] });
    expect(r).toEqual({ data: { id: 'a9' }, error: null });
    expect(sb.calls[0]).toEqual(['insert', 'assignments', { owner_id: 't1', course_id: 'c1', title: 'שברים', instructions_md: 'בהצלחה', kind: 'guided', response_mode: 'progress_only' }]);
    expect(sb.calls[1]).toEqual(['rpc', 'assign_recipients', { p_assignment_id: 'a9', p_class_ids: ['k1', 'k2'], p_private_ids: [] }]);
  });
  it('saves the chosen language of a multi-language course', async () => {
    await createNewModelAssignment('t1', { courseId: 'c1', title: 'x', instructions: '', language: 'python', columns: cols, classIds: [] });
    expect(sb.calls[0][2]).toMatchObject({ programming_language: 'python' });
  });
  it('skips the recipients call when no class was chosen', async () => {
    await createNewModelAssignment('t1', { courseId: 'c1', title: 'x', instructions: '', columns: cols, classIds: [] });
    expect(sb.calls.map((c) => c[0])).toEqual(['insert']);
  });
  it('reports a failed insert without assigning anyone', async () => {
    sb.state.insertResult = { data: null, error: { message: 'no' } };
    const r = await createNewModelAssignment('t1', { courseId: 'c1', title: 'x', instructions: '', columns: cols, classIds: ['k1'] });
    expect(r.data).toBeNull();
    expect(sb.calls.map((c) => c[0])).toEqual(['insert']);
  });
  it('keeps the saved draft when the classes could not be assigned', async () => {
    sb.state.rpcResult = { data: { ok: false, reason: 'closed' }, error: null };
    const r = await createNewModelAssignment('t1', { courseId: 'c1', title: 'x', instructions: '', columns: cols, classIds: ['k1'] });
    expect(r.data).toEqual({ id: 'a9' });
    expect(r.partial).toBe(true);
  });
});

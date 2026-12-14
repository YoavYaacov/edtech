import { beforeEach, describe, expect, it, vi } from 'vitest';

// C5: board notifications join the student's list, and opening one marks it read in its own table.
const calls = vi.hoisted(() => ({ rpc: vi.fn(), updates: [] }));
vi.mock('../../../lib/supabaseClient', () => {
  const empty = { data: [], error: null };
  const chain = (table) => {
    const q = {
      select: () => q, order: () => q, limit: () => Promise.resolve(empty),
      update: (v) => ({ in: (col, ids) => { calls.updates.push({ table, v, col, ids }); return Promise.resolve({ data: null, error: null }); } }),
      then: (res) => Promise.resolve(empty).then(res),
    };
    return q;
  };
  return { supabase: { from: chain, rpc: calls.rpc } };
});

import { fetchNotificationCenter, markNotificationsRead } from '../notificationsApi';

beforeEach(() => { calls.rpc.mockReset(); calls.updates.length = 0; });

describe('board notifications', () => {
  it('a student gets one row per unread board notification, with plain text', async () => {
    calls.rpc.mockResolvedValue({ data: [{ id: 'b1', post_id: 'p1', class_id: 'k1', class_title: 'יא׳ 1', course_id: 'c1',
      excerpt: '**מחר**   אין שיעור', created_at: '2026-12-14T10:00:00Z', read_at: null }], error: null });
    const { data } = await fetchNotificationCenter('student');
    expect(data.items).toEqual([expect.objectContaining({ kind: 'student_board', classTitle: 'יא׳ 1', excerpt: 'מחר אין שיעור',
      course_id: 'c1', absorbedEventIds: ['board:b1'] })]);
  });

  it('a failed board read leaves the rest of the list working; teachers never ask for it', async () => {
    calls.rpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    expect((await fetchNotificationCenter('student')).data.items).toEqual([]);
    await fetchNotificationCenter('teacher');
    expect(calls.rpc).toHaveBeenCalledTimes(1);
  });

  it('marking read sends board ids to their own table and the rest to notifications', async () => {
    await markNotificationsRead(['n1', 'board:b1']);
    expect(calls.updates.map((u) => [u.table, u.ids])).toEqual([['notifications', ['n1']], ['board_notifications', ['b1']]]);
  });
});

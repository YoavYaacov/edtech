import { describe, expect, it } from 'vitest';
import { boardPreview, classAssignments, isNewPost, markSeen, plainLine, readSeen, studentAssignments, topicProgress } from '../classOverview';

const NOW = Date.parse('2026-12-14T10:00:00Z');
describe('classAssignments', () => {
  const data = {
    assignments: [
      { id: 'a', title: 'A', status: 'published', due_at: '2026-12-20T00:00:00Z' },
      { id: 'b', title: 'B', status: 'published', due_at: '2026-12-10T00:00:00Z' },
      { id: 'c', title: 'C', status: 'published', due_at: '2026-12-10T00:00:00Z' },
      { id: 'd', title: 'D', status: 'closed', due_at: '2026-12-01T00:00:00Z' },
      { id: 'e', title: 'E', status: 'published', due_at: '2026-12-01T00:00:00Z', submission_required: false },
      { id: 'f', title: 'F', status: 'draft', due_at: null },
    ],
    recipients: [
      { assignment_id: 'a', student_id: 's1', submitted_at: 'x' }, { assignment_id: 'a', student_id: 's2', submitted_at: null },
      { assignment_id: 'a', student_id: 'other', submitted_at: 'x' },
      { assignment_id: 'b', student_id: 's1', submitted_at: null },
      { assignment_id: 'c', student_id: 's1', submitted_at: 'x' },
      { assignment_id: 'e', student_id: 's1', submitted_at: null },
    ],
  };
  const r = classAssignments(data, ['s1', 's2'], NOW);
  it('counts only members of this class', () => expect(r.active.find((x) => x.id === 'a')).toMatchObject({ submitted: 1, total: 2, late: false }));
  it('late = past due with someone missing; everyone submitted is not late', () => {
    expect(r.active.find((x) => x.id === 'b').late).toBe(true);
    expect(r.active.find((x) => x.id === 'c').late).toBe(false);
  });
  it('practice without submission has no count and is never late', () => expect(r.active.find((x) => x.id === 'e')).toMatchObject({ submitted: null, late: false }));
  it('late first, then by due date; drafts never shown; closed apart', () => {
    expect(r.active.map((x) => x.id)).toEqual(['b', 'e', 'c', 'a']);
    expect(r.closed.map((x) => x.id)).toEqual(['d']);
  });
  it('no data is an empty result', () => expect(classAssignments(undefined, [])).toEqual({ active: [], closed: [] }));
});

describe('topicProgress', () => {
  const topics = [{ id: 'p', parent_id: null }, { id: 'a', parent_id: 'p', title: 'A' }, { id: 'b', parent_id: 'p', title: 'B' },
    { id: 'c', parent_id: 'p', title: 'C' }, { id: 'z', parent_id: 'p', title: 'Z', is_archived: true }];
  it('counts level-2 topics, archived excluded', () => {
    expect(topicProgress(topics, new Map([['a', 'learned'], ['b', 'learning']]))).toEqual({ total: 3, learned: 1, learning: 1, notLearned: 1, current: ['B'] });
  });
});

describe('board preview', () => {
  it('pinned first, then newest, max 3, plain text', () => {
    const posts = [{ id: 1, body: 'a', created_at: '2026-12-01' }, { id: 2, body: 'b', created_at: '2026-12-05' },
      { id: 3, body: '**c** [x](http://y)', pinned: true, created_at: '2026-11-01' }, { id: 4, body: 'd', created_at: '2026-12-03' }];
    const out = boardPreview(posts);
    expect(out.map((p) => p.id)).toEqual([3, 2, 4]);
    expect(out[0].line).toBe('c x');
  });
  it('strips code and math markers', () => expect(plainLine('פתרו $x^2$\n\n```js\nx\n```')).toBe('פתרו x^2'));
});

describe('new marker', () => {
  it('nothing stored → nothing is new; stored → newer posts are new', () => {
    const store = new Map(); const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    expect(readSeen('k1', storage)).toBeNull();
    expect(isNewPost({ created_at: '2026-12-10' }, null)).toBe(false);
    markSeen('k1', '2026-12-05T00:00:00Z', storage);
    const seen = readSeen('k1', storage);
    expect(isNewPost({ created_at: '2026-12-10' }, seen)).toBe(true);
    expect(isNewPost({ created_at: '2026-12-01' }, seen)).toBe(false);
  });
  it('blocked storage never throws', () => {
    const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(readSeen('k1', bad)).toBeNull();
    expect(() => markSeen('k1', undefined, bad)).not.toThrow();
  });
});

describe('studentAssignments', () => {
  const now = new Date('2026-12-14T12:00:00Z').getTime();
  const list = [
    { id: 'a', title: 'A', status: 'published', course_id: 'c1', due_at: '2026-12-20T10:00:00Z', total: 3, submitted: 0 },
    { id: 'b', title: 'B', status: 'published', course_id: 'c1', due_at: '2026-12-10T10:00:00Z', total: 2, submitted: 1 },
    { id: 'c', title: 'C', status: 'published', course_id: 'c1', due_at: '2026-12-01T10:00:00Z', total: 2, submitted: 2 },
    { id: 'd', title: 'D', status: 'closed', course_id: 'c1', due_at: '2026-11-01T10:00:00Z', total: 1, submitted: 1 },
    { id: 'e', title: 'E', status: 'published', course_id: 'c2', due_at: null, total: 1, submitted: 0 },
  ];
  it('keeps one subject, late first, done last, closed apart', () => {
    const r = studentAssignments(list, 'c1', now);
    expect(r.active.map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(r.active[0].late).toBe(true);
    expect(r.active[2]).toMatchObject({ done: true, late: false });
    expect(r.closed.map((x) => x.id)).toEqual(['d']);
  });
  it('no due date is never late', () => {
    expect(studentAssignments(list, 'c2', now).active[0].late).toBe(false);
  });
});

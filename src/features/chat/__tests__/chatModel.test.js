import { describe, expect, it } from 'vitest';
import { POLL_OVERLAP_MS, canSend, mergeMessages, messageRows, sinceFor, visibleChats, inCourse, unreadIn, bubbleHue } from '../chatModel';

const m = (id, created, extra = {}) => ({ id, created_at: created, updated_at: created, author_name: 'נועה', mine: false, ...extra });

describe('chat model', () => {
  it('polls from the newest change minus a small overlap, or from the server time when empty', () => {
    const since = sinceFor([m('a', '2026-12-15T10:00:00Z'), m('b', '2026-12-15T10:01:00Z', { updated_at: '2026-12-15T10:05:00Z' })], null);
    expect(new Date(since).getTime()).toBe(new Date('2026-12-15T10:05:00Z').getTime() - POLL_OVERLAP_MS);
    expect(sinceFor([], '2026-12-15T12:00:00Z')).toBe(new Date(new Date('2026-12-15T12:00:00Z').getTime() - POLL_OVERLAP_MS).toISOString());
    expect(sinceFor([], null)).toBeNull();
  });

  it('merges by id: a changed copy replaces the old one, an older copy does not, order is by time', () => {
    const cur = [m('a', '2026-12-15T10:00:00Z'), m('b', '2026-12-15T10:01:00Z')];
    const out = mergeMessages(cur, [
      { ...cur[1], deleted: true, updated_at: '2026-12-15T10:09:00Z' },
      m('c', '2026-12-15T09:59:00Z'),
      { ...cur[0], body: 'old', updated_at: '2026-12-15T09:00:00Z' },
    ]);
    expect(out.map((x) => x.id)).toEqual(['c', 'a', 'b']);
    expect(out[2].deleted).toBe(true);
    expect(out[1].body).toBeUndefined();
    expect(mergeMessages(cur, [])).toBe(cur);
  });

  it('adds a day row per day and groups one author\'s messages within five minutes', () => {
    const rows = messageRows([
      m('a', '2026-12-14T10:00:00'), m('b', '2026-12-14T10:02:00'), m('c', '2026-12-14T10:20:00'),
      m('d', '2026-12-15T10:21:00'), m('e', '2026-12-15T10:22:00', { author_name: 'אורי' }),
    ]);
    expect(rows.map((r) => (r.type === 'day' ? 'day' : `${r.message.id}${r.first ? '*' : ''}`))).toEqual(['day', 'a*', 'b', 'c*', 'day', 'd*', 'e*']);
  });

  it('lists active conversations and class chats; a search finds anyone', () => {
    const chats = [
      { kind: 'class', class_id: 'k1', title: 'יא׳ 1', course_title: 'מתמטיקה', last_at: null },
      { kind: 'direct', person_id: 's1', title: 'נועה כהן', last_at: '2026-12-15T10:00:00Z' },
      { kind: 'direct', person_id: 's2', title: 'אורי לוי', last_at: null },
    ];
    expect(visibleChats(chats, '').map((c) => c.title)).toEqual(['יא׳ 1', 'נועה כהן']);
    expect(visibleChats(chats, 'אורי').map((c) => c.title)).toEqual(['אורי לוי']);
    expect(visibleChats(chats, 'מתמטיקה').map((c) => c.title)).toEqual(['יא׳ 1']);
  });

  it('sends only non-blank text up to 2000 characters', () => {
    expect(canSend('  ')).toBe(false);
    expect(canSend('שלום')).toBe(true);
    expect(canSend('x'.repeat(2000))).toBe(true);
    expect(canSend('x'.repeat(2001))).toBe(false);
  });
});

describe('inCourse / unreadIn', () => {
  const chats = [
    { kind: 'class', class_id: 'k1', unread: 2 },
    { kind: 'class', class_id: 'k3', unread: 5 },
    { kind: 'direct', person_id: 't1', unread: 1 },
  ];
  it('keeps only the course class chats and every personal chat', () => {
    expect(inCourse(chats, new Set(['k1'])).map((c) => c.class_id ?? c.person_id)).toEqual(['k1', 't1']);
    expect(inCourse(chats, new Set()).map((c) => c.kind)).toEqual(['direct']);
  });
  it('shows everything with no filter', () => { expect(inCourse(chats, null)).toHaveLength(3); });
  it('counts unread only in what is shown', () => {
    expect(unreadIn(chats, new Set(['k1']))).toBe(3);
    expect(unreadIn(chats, null)).toBe(8);
  });
});

describe('bubbleHue', () => {
  const near = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  it('every bubble takes a neighbouring shade of the conversation colour, never the same and never a far one', () => {
    for (const conv of [0, 45, 205, 262, 335]) {
      const all = [{ mine: true }, { from_teacher: true }, { author_id: 's1' }, { author_id: 's2' }, { author_id: 's3' }, { author_name: 'דנה' }]
        .map((m) => bubbleHue(conv, m));
      all.forEach((h) => { expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThan(360); expect(near(h, conv)).toBeGreaterThan(0); expect(near(h, conv)).toBeLessThanOrEqual(40); });
    }
  });
  it('mine and the teacher lean to opposite sides, and a student keeps the same shade', () => {
    expect(bubbleHue(200, { mine: true })).toBe(172);
    expect(bubbleHue(200, { from_teacher: true })).toBe(228);
    expect(bubbleHue(10, { mine: true })).toBe(342);
    expect(bubbleHue(200, { author_id: 'abc' })).toBe(bubbleHue(200, { author_id: 'abc' }));
  });
});

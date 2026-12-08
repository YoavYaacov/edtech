import { describe, it, expect } from 'vitest';
import { filterLessons, suggestLessons, topicIndex, unitsOf } from '../lessonPicker';

const topics = [
  { id: 'u1', title: 'יחידה א', parent_id: null, position: 0 },
  { id: 'm1', title: 'לולאות', parent_id: 'u1', position: 0 },
  { id: 'm2', title: 'פונקציות', parent_id: 'u1', position: 1 },
  { id: 'u2', title: 'יחידה ב', parent_id: null, position: 1 },
  { id: 'm3', title: 'רקורסיה', parent_id: 'u2', position: 0 },
  { id: 's1', title: 'for', parent_id: 'm1', position: 0 },
];
const lessons = [
  { id: 'L1', title: 'לולאת for', topics: [{ topic_id: 's1' }] },
  { id: 'L2', title: 'הגדרת פונקציה', topics: [{ topic_id: 'm2' }] },
  { id: 'L3', title: 'רקורסיה בסיסית', topics: [{ topic_id: 'm3' }] },
];

describe('lessonPicker', () => {
  it('maps topics to unit and main topic', () => {
    expect(topicIndex(topics).get('s1')).toEqual({ unitId: 'u1', mainId: 'm1' });
    expect(unitsOf(topics).map((u) => u.id)).toEqual(['u1', 'u2']);
  });
  it('filters by query and unit', () => {
    expect(filterLessons(lessons, topics, { query: 'רקור' }).map((l) => l.id)).toEqual(['L3']);
    expect(filterLessons(lessons, topics, { unitId: 'u1' }).map((l) => l.id)).toEqual(['L1', 'L2']);
    expect(filterLessons(lessons, topics, {}).length).toBe(3);
  });
  it('suggests learning and next', () => {
    const st = new Map([['m1', 'learned'], ['m2', 'learning']]);
    const r = suggestLessons(lessons, topics, st);
    expect(r.learning.id).toBe('L2');
    expect(r.next.id).toBe('L3');
  });
  it('no suggestions without status', () => {
    expect(suggestLessons(lessons, topics, null)).toEqual({ learning: null, next: null });
  });
});

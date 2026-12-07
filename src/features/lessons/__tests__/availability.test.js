import { describe, expect, it } from 'vitest';
import { availableClassIds, classStates, distinctStudents } from '../availability';

// unit u1 → main topics m1, m2 → sub-topic s1 (child of m1)
const topics = [
  { id: 'u1', parent_id: null }, { id: 'm1', parent_id: 'u1' }, { id: 'm2', parent_id: 'u1' }, { id: 's1', parent_id: 'm1' },
  { id: 'gone', parent_id: 'u1', is_archived: true },
];
const classes = [{ id: 'k1', members: [{ student_id: 'a' }, { student_id: 'b' }] }, { id: 'k2', members: [{ student_id: 'b' }] }];
const st = (class_id, topic_id, status) => ({ class_id, topic_id, status });
const run = (lessonTopicIds, statuses, early = []) => Object.fromEntries(classStates({ lessonTopicIds, topics, statuses, classes, early }));

describe('availability (mirrors private.topic_anchor_open)', () => {
  it('a main topic is open when its own status is learning/learned', () => {
    expect(run(['m1'], [st('k1', 'm1', 'learning'), st('k2', 'm1', 'learned')])).toEqual({ k1: 'open', k2: 'open' });
    expect(run(['m1'], [st('k1', 'm1', 'not_started')])).toEqual({ k1: 'none', k2: 'none' });
  });
  it('a sub-topic uses its parent main topic', () => {
    expect(run(['s1'], [st('k1', 'm1', 'learning')]).k1).toBe('open');
    expect(run(['s1'], [st('k1', 's1', 'learning')]).k1).toBe('none');
  });
  it('a unit uses any of its (non-archived) main topics', () => {
    expect(run(['u1'], [st('k1', 'm2', 'learned')]).k1).toBe('open');
    expect(run(['u1'], [st('k1', 'gone', 'learned')]).k1).toBe('none');
  });
  it('early access shows when the topic is not open, and open wins when both hold', () => {
    expect(run(['m1'], [], ['k2'])).toEqual({ k1: 'none', k2: 'early' });
    expect(run(['m1'], [st('k2', 'm1', 'learning')], ['k2']).k2).toBe('open');
  });
  it('archived or unknown lesson topics open nothing', () => {
    expect(run(['gone', 'nope'], [st('k1', 'gone', 'learning')]).k1).toBe('none');
  });
  it('distinct students count a student in two classes once', () => {
    expect(distinctStudents(classes, new Set(['k1', 'k2']))).toBe(2);
    expect(distinctStudents(classes, availableClassIds(new Map([['k1', 'open'], ['k2', 'none']])))).toBe(2);
  });
});

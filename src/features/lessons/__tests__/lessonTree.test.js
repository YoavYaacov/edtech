import { describe, expect, it } from 'vitest';
import { buildLessonTree, placementsOf } from '../lessonTree';

const T = (id, parent_id, position = 1, o = {}) => ({ id, parent_id, title: id, position, is_archived: false, ...o });
// unit U (topics A, B; A has sub-topic A1), unit V (topic C), unit W (no lessons)
const topics = [T('U', null, 1), T('A', 'U', 1), T('A1', 'A', 1), T('B', 'U', 2), T('V', null, 2), T('C', 'V', 1), T('W', null, 3), T('X', 'U', 3, { is_archived: true })];
const byId = new Map(topics.map((t) => [t.id, t]));
const L = (id, topicIds, created_at = '2026-12-01') => ({ id, title: id, topicIds, created_at });

describe('placementsOf', () => {
  it('a unit plus its topic → only the topic (the most specific place)', () => {
    expect(placementsOf(['U', 'A'], byId)).toEqual(['A']);
  });
  it('two sibling topics → both', () => {
    expect(placementsOf(['A', 'B'], byId).sort()).toEqual(['A', 'B']);
  });
  it('a unit alone stays on the unit; unknown topics are ignored', () => {
    expect(placementsOf(['V', 'nope'], byId)).toEqual(['V']);
  });
});

describe('buildLessonTree', () => {
  const tree = buildLessonTree(topics, [
    L('both', ['U', 'A', 'B'], '2026-12-03'), L('first', ['A'], '2026-12-01'), L('unitOnly', ['V']), L('deep', ['A1']),
    L('none', []), L('archivedOnly', ['X']),
  ]);
  it('a lesson on two topics is listed under each of them, oldest first', () => {
    const u = tree.units.find((x) => x.id === 'U');
    expect(u.children.find((c) => c.id === 'A').lessons.map((l) => l.id)).toEqual(['first', 'both']);
    expect(u.children.find((c) => c.id === 'B').lessons.map((l) => l.id)).toEqual(['both']);
    expect(u.count).toBe(3); // first, both, deep — distinct
  });
  it('keeps sub-topics, unit-level lessons, and drops branches without lessons', () => {
    const u = tree.units.find((x) => x.id === 'U');
    expect(u.children.find((c) => c.id === 'A').children.map((c) => c.id)).toEqual(['A1']);
    expect(tree.units.find((x) => x.id === 'V').lessons.map((l) => l.id)).toEqual(['unitOnly']);
    expect(tree.units.map((x) => x.id)).toEqual(['U', 'V']);
  });
  it('a unit keeps its colour by its place among all units', () => {
    expect(tree.units[0].hue).not.toBe(tree.units[1].hue);
    expect(buildLessonTree(topics, [L('c', ['C'])]).units[0].hue).toBe(tree.units[1].hue);
  });
  it('lessons with no usable topic go to the loose group', () => {
    expect(tree.loose.map((l) => l.id).sort()).toEqual(['archivedOnly', 'none']);
    expect(tree.total).toBe(6);
  });
});

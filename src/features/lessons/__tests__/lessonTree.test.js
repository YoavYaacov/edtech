import { describe, expect, it } from 'vitest';
import { buildLessonTree, homeOf, placementsOf } from '../lessonTree';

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

describe('homeOf', () => {
  // the circle case: four sub-topics of one topic → the topic, all four as tags
  const ts = [T('G', null, 1), T('C', 'G', 1), T('c1', 'C', 1), T('c2', 'C', 2), T('c3', 'C', 3), T('D', 'G', 2), T('H', null, 2), T('h1', 'H', 1)];
  const m = new Map(ts.map((t) => [t.id, t]));
  const order = new Map(ts.map((t, i) => [t.id, i]));
  it('sub-topics of one topic → that topic', () => {
    expect(homeOf(['c3', 'c1', 'c2'], m, order)).toEqual({ home: 'C', tags: ['c1', 'c2', 'c3'] });
  });
  it('topics in different branches of a unit → the unit', () => {
    expect(homeOf(['c1', 'D'], m, order).home).toBe('G');
  });
  it('places in two units → the unit with more places; every place is a tag', () => {
    expect(homeOf(['h1', 'c1', 'c2'], m, order)).toEqual({ home: 'C', tags: ['c1', 'c2', 'h1'] });
    expect(homeOf(['h1', 'D'], m, order)).toEqual({ home: 'D', tags: ['D', 'h1'] });
  });
});

describe('buildLessonTree (byTopic: the older tree with tiles)', () => {
  const tree = buildLessonTree(topics, [
    L('both', ['U', 'A', 'B'], '2026-12-03'), L('first', ['A'], '2026-12-01'), L('unitOnly', ['V']), L('deep', ['A1']),
    L('none', []), L('archivedOnly', ['X']),
  ], { byTopic: true });
  it('a lesson on two topics is shown once, under their common topic, with the topics as tags', () => {
    const u = tree.units.find((x) => x.id === 'U');
    expect(u.lessons.map((l) => l.id)).toEqual(['both']);
    expect(u.lessons[0].tags).toEqual(['A', 'B']);
    expect(u.children.find((c) => c.id === 'A').lessons.map((l) => l.id)).toEqual(['first']);
    expect(u.children.find((c) => c.id === 'B')).toBeUndefined(); // B held only "both"
    expect(u.count).toBe(3); // first, both, deep
  });
  it('a lesson on one topic has no tags', () => {
    const a = tree.units.find((x) => x.id === 'U').children.find((c) => c.id === 'A');
    expect(a.lessons[0].tags).toBeUndefined();
  });
  it('keeps sub-topics, unit-level lessons, and drops branches without lessons', () => {
    const u = tree.units.find((x) => x.id === 'U');
    expect(u.children.find((c) => c.id === 'A').children.map((c) => c.id)).toEqual(['A1']);
    expect(tree.units.find((x) => x.id === 'V').lessons.map((l) => l.id)).toEqual(['unitOnly']);
    expect(tree.units.map((x) => x.id)).toEqual(['U', 'V']);
  });
  it('a unit keeps its colour by its place among all units', () => {
    expect(tree.units[0].hue).not.toBe(tree.units[1].hue);
    expect(buildLessonTree(topics, [L('c', ['C'])], { byTopic: true }).units[0].hue).toBe(tree.units[1].hue);
  });
  it('lessons with no usable topic go to the loose group', () => {
    expect(tree.loose.map((l) => l.id).sort()).toEqual(['archivedOnly', 'none']);
    expect(tree.total).toBe(6);
    // nothing is shown twice
    const ids = []; const walk = (n) => { ids.push(...n.lessons.map((l) => l.id)); n.children.forEach(walk); };
    tree.units.forEach(walk);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('buildLessonTree (default: one list per unit, Yoav 30.12)', () => {
  const N = (id, topicIds, n, created_at = '2026-12-01') => ({ id, title: id, topicIds, lesson_number: n, created_at });
  const tree = buildLessonTree(topics, [
    N('both', ['U', 'A', 'B'], '1.3'), N('first', ['A'], '1.10'), N('deep', ['A1'], '1.2'), N('bOnly', ['B'], null, '2026-11-01'),
    N('unitOnly', ['V'], '2.1'), N('none', [], null),
  ]);
  it('every lesson of a unit in one list, by number, unnumbered last; no tiles, no tags', () => {
    const u = tree.units.find((x) => x.id === 'U');
    expect(u.lessons.map((l) => l.id)).toEqual(['deep', 'both', 'first', 'bOnly']);
    expect(u.children).toEqual([]);
    expect(u.lessons.some((l) => l.tags)).toBe(false);
    expect(u.count).toBe(4);
  });
  it('units keep their order and colour; loose stays loose; total counts each lesson once', () => {
    expect(tree.units.map((x) => x.id)).toEqual(['U', 'V']);
    expect(tree.units[1].hue).toBe(buildLessonTree(topics, [N('c', ['C'], null)], { byTopic: true }).units[0].hue);
    expect(tree.loose.map((l) => l.id)).toEqual(['none']);
    expect(tree.total).toBe(6);
  });
});

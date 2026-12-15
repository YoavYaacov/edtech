import { describe, expect, it } from 'vitest';
import { hasParts, leafRows, partLetter, partName, structureQuestions, unitLabel, unitLocation } from '../questionParts';

const rows = [
  { id: 'q2', position: 2 },
  { id: 'q1', position: 1 },
  { id: 'p2', parent_id: 'q2', position: 1, part_label: null },
  { id: 'p1', parent_id: 'q2', position: 0, part_label: '' },
  { id: 'p3', parent_id: 'q2', position: 2, part_label: '(iii)' },
  { id: 'q3', position: 3 },
];

describe('questionParts', () => {
  it('letters and labels', () => {
    expect(partLetter(0)).toBe('א');
    expect(partLetter(2)).toBe('ג');
    expect(partLetter(22)).toBe('23');
    expect(partName({ part_label: '  ' }, 1)).toBe('ב');
    expect(partName({ part_label: '(1)' }, 1)).toBe('(1)');
  });
  it('groups parts under their question, in order', () => {
    const { questions, units } = structureQuestions(rows);
    expect(questions.map((q) => q.id)).toEqual(['q1', 'q2', 'q3']);
    expect(questions[1].parts.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(units.map((u) => u.id)).toEqual(['q1', 'p1', 'p2', 'p3', 'q3']);
    expect(units.map(unitLabel)).toEqual(['1', '2א', '2ב', '2(iii)', '3']);
  });
  it('old rows without parent_id stay plain questions', () => {
    const plain = [{ id: 'a', position: 1 }, { id: 'b', position: 2 }];
    const { questions, units } = structureQuestions(plain);
    expect(questions.every((q) => q.parts.length === 0)).toBe(true);
    expect(units.map((u) => u.id)).toEqual(['a', 'b']);
    expect(hasParts(plain)).toBe(false);
    expect(leafRows(plain)).toHaveLength(2);
  });
  it('leaf rows leave out stems', () => {
    expect(leafRows(rows).map((r) => r.id).sort()).toEqual(['p1', 'p2', 'p3', 'q1', 'q3']);
    expect(hasParts(rows)).toBe(true);
  });
  it('locates a unit for links', () => {
    expect(unitLocation(rows, 'q3')).toEqual({ q: 3, p: null });
    expect(unitLocation(rows, 'p2')).toEqual({ q: 2, p: 2 });
    expect(unitLocation(rows, 'zz')).toBeNull();
  });
});

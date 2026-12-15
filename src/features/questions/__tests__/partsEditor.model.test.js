import { describe, expect, it } from 'vitest';
import { emptyPart, partImagesDirty, partsFromRows, partsInvalid, partsToPayload, savedAltFor } from '../PartsEditor';
import { reviewUnits } from '../../review/reviewApi';
import { deepLinkFor } from '../../notifications/notificationsApi';

describe('parts editor model (M8)', () => {
  it('reads saved parts in order, with hints by level and the solution', () => {
    const rows = [
      { id: 'p2', position: 1, label: '', body_md: 'ב', points: null, question_part_hints: [], question_part_solutions: null },
      { id: 'p1', position: 0, label: 'ראשון', body_md: 'א', points: '10.00',
        question_part_hints: [{ level: 2, content_md: 'h2' }, { level: 1, content_md: 'h1' }],
        question_part_solutions: [{ solution_code: '', explanation_md: 'ex', final_answer_md: '42' }] },
    ];
    const parts = partsFromRows(rows);
    expect(parts.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(parts[0]).toMatchObject({ label: 'ראשון', points: '10', hints: ['h1', 'h2', ''], final_answer_md: '42', explanation_md: 'ex' });
    expect(parts[1].points).toBe('');
  });

  it('sends hints without gaps, renumbered from 1, and points as a number or null', () => {
    const p = { ...emptyPart(), label: '  ג ', points: '7.5', hints: ['', 'second', 'third'] };
    const [out] = partsToPayload([p]);
    expect(out).toMatchObject({ id: null, label: 'ג', points: 7.5 });
    expect(out.hints).toEqual([{ level: 1, content_md: 'second' }, { level: 2, content_md: 'third' }]);
    expect(partsToPayload([{ ...p, points: '' }])[0].points).toBeNull();
  });

  it('flags points out of range', () => {
    expect(partsInvalid([{ ...emptyPart(), points: '-1' }])).toBe(true);
    expect(partsInvalid([{ ...emptyPart(), points: '1001' }])).toBe(true);
    expect(partsInvalid([{ ...emptyPart(), points: '20' }, emptyPart()])).toBe(false);
  });
});

describe('review units (M8)', () => {
  it('reviews each part with its question stem, and plain questions as before', () => {
    const rows = [
      { id: 'q1', position: 1, title: 'רגילה', body_md: 'b1' },
      { id: 'q2', position: 2, title: 'חקירה', body_md: 'stem', parent_id: null },
      { id: 'q2b', position: 1, title: 'חקירה', body_md: 'part b', parent_id: 'q2', part_label: null },
      { id: 'q2a', position: 0, title: 'חקירה', body_md: 'part a', parent_id: 'q2', part_label: null },
    ];
    const u = reviewUnits(rows);
    expect(u.map((x) => x.label)).toEqual(['1', '2א', '2ב']);
    expect(u[0].stem).toBeNull();
    expect(u[1].stem).toEqual({ id: 'q2', title: 'חקירה', body_md: 'stem' });
  });
});

describe('student deep link with a part', () => {
  it('adds ?p= only when the item points at a part', () => {
    expect(deepLinkFor('student', { kind: 'student_returned', assignment_id: 'a', position: 2, part: 3 })).toBe('/student/assignments/a?q=2&p=3');
    expect(deepLinkFor('student', { kind: 'student_returned', assignment_id: 'a', position: 2, part: null })).toBe('/student/assignments/a?q=2');
  });
});

describe('part images helpers', () => {
  const saved = [{ key: 'a', images: [{ id: 'i1', key: 'i1', alt_text: 'גרף' }] }, { key: 'b', images: [] }];
  it('is clean when nothing changed', () => {
    expect(partImagesDirty(saved.map((p) => ({ ...p, images: [...p.images] })), saved)).toBe(false);
  });
  it('notices an added, removed or re-described image', () => {
    expect(partImagesDirty([saved[0], { key: 'b', images: [{ key: 'n1', alt_text: '' }] }], saved)).toBe(true);
    expect(partImagesDirty([{ key: 'a', images: [{ ...saved[0].images[0], removed: true }] }, saved[1]], saved)).toBe(true);
    expect(partImagesDirty([{ key: 'a', images: [{ ...saved[0].images[0], alt_text: 'אחר' }] }, saved[1]], saved)).toBe(true);
  });
  it('treats a new part with no images as clean', () => {
    expect(partImagesDirty([...saved, { key: 'c', images: [] }], saved)).toBe(false);
  });
  it('gives the saved descriptions of one part by image id', () => {
    expect(savedAltFor(saved, 'a')).toEqual({ i1: 'גרף' });
    expect(savedAltFor(saved, 'zz')).toEqual({});
  });
});

describe('part count in lists', () => {
  it('reads the embedded count and treats a missing one as no parts', async () => {
    const { partCountOf } = await import('../questionsApi');
    expect(partCountOf({ question_parts: [{ count: 3 }] })).toBe(3);
    expect(partCountOf({ question_parts: [] })).toBe(0);
    expect(partCountOf({})).toBe(0);
  });
});

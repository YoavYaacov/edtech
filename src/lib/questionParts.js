// Multi-part questions (M8). In a published assignment, a question with parts is one top-level row of
// assignment_questions (the shared stem) plus one child row per part (parent_id = that row). Every answer, hint,
// final answer, solution and progress report belongs to a "unit": a part, or a question that has no parts.
// Before M8 the rows have no parent_id at all, so everything below treats them as plain questions.

const LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת';

// א, ב, ג … (after the 22nd part: the number)
export const partLetter = (i) => (i >= 0 && i < LETTERS.length ? LETTERS[i] : String(i + 1));
export const partName = (row, i) => (typeof row?.part_label === 'string' && row.part_label.trim()) || partLetter(i);

const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0);

// rows: assignment_questions rows in any order → { questions, units }
// questions: top-level rows, in order, each with `number` (1-based) and `parts` (possibly empty)
// units: what a student answers, in order: the parts of a question with parts, otherwise the question itself
export function structureQuestions(rows) {
  const list = rows ?? [];
  const kids = new Map();
  for (const r of list) {
    if (!r.parent_id) continue;
    const arr = kids.get(r.parent_id) ?? [];
    arr.push(r);
    kids.set(r.parent_id, arr);
  }
  const questions = list.filter((r) => !r.parent_id).sort(byPosition).map((q, qi) => {
    const number = qi + 1;
    const parts = (kids.get(q.id) ?? []).sort(byPosition)
      .map((p, pi) => ({ ...p, number, partIndex: pi, partName: partName(p, pi), parentRow: q }));
    return { ...q, number, parts };
  });
  const units = questions.flatMap((q) => (q.parts.length ? q.parts : [q]));
  return { questions, units };
}

// Short label of a unit: "3" for a plain question, "3א" for a part
export const unitLabel = (u) => (u?.parentRow ? `${u.number}${u.partName}` : String(u?.number ?? ''));

// Leaf rows only (counts of "how many to answer"): a top-level row with child rows is a stem, not something to answer
export function leafRows(rows) {
  const parents = new Set((rows ?? []).filter((r) => r.parent_id).map((r) => r.parent_id));
  return (rows ?? []).filter((r) => !parents.has(r.id));
}

export const hasParts = (rows) => (rows ?? []).some((r) => r.parent_id);

// The question (1-based number) and part (1-based, or null) a unit row lives at, for ?q=…&p=… links.
export function unitLocation(rows, aqId) {
  const { questions } = structureQuestions(rows);
  for (const q of questions) {
    if (q.id === aqId) return { q: q.number, p: null };
    const i = q.parts.findIndex((p) => p.id === aqId);
    if (i >= 0) return { q: q.number, p: i + 1 };
  }
  return null;
}

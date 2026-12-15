import { describe, expect, it } from 'vitest';
import { hintParts, planSplit, splitByMarkers, stripSummary } from '../splitParts';

const body = 'בכד יש כדורים.\r\n\r\n**א.** כמה כדורים יש?\r\n\r\n**ב.** מה ההסתברות?\r\n\r\n**ג.** חוזרים 5 פעמים.';
const finalAnswer = '**א.** `15` כחולים  **ב.** $\\frac{17}{101}$  **ג.** $0.036$';
const explanation = 'הכנה משותפת.\r\n\r\n**א.** נסמן $r$.\r\n\r\n**ב.** בייס.\r\n\r\n**ג.** בינומי.\r\n\r\n**תשובה סופית (לפי מפתח התשובות במקור):** **א.** 15 **ב.** 1 **ג.** 0.03';

describe('splitByMarkers', () => {
  it('splits bold markers and keeps the stem', () => {
    const r = splitByMarkers(body, { lineStart: true });
    expect(r.pre).toBe('בכד יש כדורים.');
    expect(r.parts).toEqual(['כמה כדורים יש?', 'מה ההסתברות?', 'חוזרים 5 פעמים.']);
  });
  it('splits plain markers at the start of a line', () => {
    const r = splitByMarkers('שאלה.\nא. ראשון\nב. שני', { lineStart: true });
    expect(r.parts).toEqual(['ראשון', 'שני']);
  });
  it('ignores a letter out of order and needs two parts', () => {
    expect(splitByMarkers('**ב.** רק ב\n**א.** רק א', { lineStart: true })).toBeNull();
    expect(splitByMarkers('**א.** רק אחד', { lineStart: true })).toBeNull();
  });
  it('does not take a bold marker in the middle of a line as a part in the body', () => {
    expect(splitByMarkers('ראו **א.** ו־**ב.** בטקסט', { lineStart: true })).toBeNull();
  });
});

describe('stripSummary', () => {
  it('drops the closing final-answer summary', () => {
    expect(stripSummary(explanation)).not.toMatch(/תשובה סופית/);
    expect(stripSummary('בלי סיכום')).toBe('בלי סיכום');
  });
});

describe('hintParts', () => {
  it('reads the parts a hint names', () => {
    expect(hintParts('סעיף ב: בייס.', 3)).toEqual([1]);
    expect(hintParts('ב ו-ג: בינומי.', 3)).toEqual([1, 2]);
    expect(hintParts('ב ו־ג: השתמשו בתשובת סעיף ב.', 3)).toEqual([1, 2]);
    expect(hintParts('סעיפים א ו־ג.', 3)).toEqual([0, 2]);
    expect(hintParts('סעיפים ב, ג: משלים.', 3)).toEqual([1, 2]);
    expect(hintParts('בנות פי 1.5 מבנים.', 3)).toEqual([]);
    expect(hintParts('כל סעיף בודד נפתר לבד.', 3)).toEqual([]);
    expect(hintParts('סעיף ד: מחוץ לטווח.', 3)).toEqual([]);
  });
});

describe('planSplit', () => {
  const hints = ['סמנו $r$.', 'סעיף ב: בייס.', 'ב ו-ג: בינומי.'];

  it('builds one part per marker, with its answer, explanation and hints', () => {
    const plan = planSplit({ body_md: body, final_answer_md: finalAnswer, explanation_md: explanation, hints });
    expect(plan.ok).toBe(true);
    expect(plan.stem).toBe('בכד יש כדורים.');
    expect(plan.parts.map((p) => p.body_md)).toEqual(['כמה כדורים יש?', 'מה ההסתברות?', 'חוזרים 5 פעמים.']);
    expect(plan.parts.map((p) => p.final_answer_md)).toEqual(['`15` כחולים', '$\\frac{17}{101}$', '$0.036$']);
    expect(plan.parts[0].explanation_md).toBe('הכנה משותפת.\n\nנסמן $r$.');
    expect(plan.parts[2].explanation_md).toBe('בינומי.');
    expect(plan.parts[0].hints).toEqual(['סמנו $r$.', '', '']);
    expect(plan.parts[1].hints).toEqual(['סעיף ב: בייס.', 'ב ו-ג: בינומי.', '']);
    expect(plan.parts[2].hints).toEqual(['ב ו-ג: בינומי.', '', '']);
    expect(plan.parts.every((p) => p.label === '' && p.id === null)).toBe(true);
    expect(plan.notes).toEqual({ finalAnswer: 'split', explanation: 'split', hintsLeft: 0 });
  });

  it('puts an answer or explanation that does not split into the first part, whole', () => {
    const plan = planSplit({ body_md: body, final_answer_md: '42', explanation_md: '**א.** רק א\n**ב.** רק ב', hints: [] });
    expect(plan.ok).toBe(true);
    expect(plan.parts[0].final_answer_md).toBe('42');
    expect(plan.parts[0].explanation_md).toBe('**א.** רק א\n**ב.** רק ב');
    expect(plan.parts.slice(1).every((p) => p.final_answer_md === '' && p.explanation_md === '')).toBe(true);
    expect(plan.notes).toMatchObject({ finalAnswer: 'whole', explanation: 'whole' });
    expect(planSplit({ body_md: body }).notes).toMatchObject({ finalAnswer: 'none', explanation: 'none' });
  });

  it('splits plain markers and reads hints that name a part with a geresh', () => {
    const plan = planSplit({ body_md: 'נתונה סדרה.\r\n\r\nא. מצאו.\r\nב. הוכיחו.\r\nג. חשבו.\r\n',
      hints: ['זכרו נוסחה.', "בסעיף ג' מצאו קודם את n."] });
    expect(plan.parts.map((p) => p.body_md)).toEqual(['מצאו.', 'הוכיחו.', 'חשבו.']);
    expect(plan.parts[2].hints[0]).toBe("בסעיף ג' מצאו קודם את n.");
  });

  it('refuses a question without parts in its text, or one that already has parts', () => {
    expect(planSplit({ body_md: 'שאלה רגילה' })).toEqual({ ok: false, reason: 'none' });
    expect(planSplit({ body_md: body, existingParts: 2 })).toEqual({ ok: false, reason: 'hasParts' });
  });

  it('counts hints that did not fit', () => {
    const many = ['סעיף א: 1', 'סעיף א: 2', 'סעיף א: 3', 'סעיף א: 4'];
    expect(planSplit({ body_md: body, hints: many }).notes.hintsLeft).toBe(1);
  });
});

describe('bold markers with a label', () => {
  it('splits "**א. label:**" and keeps the label bold', () => {
    const exp = '**עץ:** גבר $0.4$.\n\n**א. גבר בלי משקפיים:** $0.24$.\n\n**ב. אישה עם משקפיים:** $0.24$.';
    const r = splitByMarkers(exp);
    expect(r.pre).toBe('**עץ:** גבר $0.4$.');
    expect(r.parts).toEqual(['**גבר בלי משקפיים:** $0.24$.', '**אישה עם משקפיים:** $0.24$.']);
  });
  it('splits a final answer written as "**ב. i.**"', () => {
    const r = splitByMarkers('**א.** $12$  **ב. i.** $\\frac{28}{75}$  **ii.** $\\frac23$');
    expect(r.parts).toEqual(['$12$', '**i.** $\\frac{28}{75}$  **ii.** $\\frac23$']);
  });
  it('still splits plain bold markers the same way', () => {
    expect(splitByMarkers('**א.** x **ב.** y').parts).toEqual(['x', 'y']);
  });
});

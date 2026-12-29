import { describe, expect, it } from 'vitest';
import { checkAgainstSchema, keywordsUsed, SCHEMA, SUPPORTED_KEYWORDS } from '../schemaCheck';
import { indexCourse, norm, validateFile } from '../validate';
import { buildPayload } from '../payload';
import { analyze, importItems, indexBank } from '../model';
import tree from './fixtures/topics-tree.json';
import math from './fixtures/example-math.json';
import cs from './fixtures/example-cs.json';
import bad from './fixtures/bad-cs.json';

// The teacher's courses as the page builds them (from the database); here from the helpers' topic tree.
function toCourses() {
  return tree.subjects.map((s) => {
    const topics = [];
    const rec = (nodes, parent) => nodes.forEach((n, i) => { topics.push({ id: n.id, parent_id: parent, title: n.title, position: i, is_archived: false }); rec(n.children ?? [], n.id); });
    rec(s.topics, null);
    return indexCourse({ id: s.id, title: s.title, programming_language: s.programming_language ?? null, topics });
  });
}
const COURSES = toCourses();
const msgs = (r, level) => r.issues.filter((x) => x.level === level).map((x) => `${x.q ?? '-'}|${x.where}|${x.msg}`);

describe('schema checker', () => {
  it('understands every keyword the official schema uses', () => {
    const unknown = [...keywordsUsed()].filter((k) => !SUPPORTED_KEYWORDS.has(k) && !['format', 'version', 'course', 'course_id', 'batch', 'source', 'questions'].includes(k));
    // property names are collected too; anything left must be a keyword we know or a property name of the schema
    const props = new Set(); const walk = (n) => { if (n && typeof n === 'object') { Object.entries(n).forEach(([k, v]) => { if (k === 'properties') Object.keys(v).forEach((p) => props.add(p)); walk(v); }); } };
    walk(SCHEMA);
    expect(unknown.filter((k) => !props.has(k))).toEqual([]);
  });
  it('accepts both official examples', () => {
    expect(checkAgainstSchema(math)).toEqual([]);
    expect(checkAgainstSchema(cs)).toEqual([]);
  });
  it('reports wrong values with a path', () => {
    const r = checkAgainstSchema({ format: 'hevanti-questions', version: 1, course: 'x', questions: [{ ref: 'a b', title: 't', body_md: '', difficulty: 'easy', tags: ['']} ] });
    expect(r.map((x) => x.path.join('.'))).toEqual(expect.arrayContaining(['questions.0.ref', 'questions.0.difficulty', 'questions.0.tags.0']));
  });
});

describe('validateFile (same rules as questions.py)', () => {
  it('official examples have no errors and no warnings', () => {
    for (const f of [math, cs]) {
      const r = validateFile(f, {}, COURSES);
      expect(r.issues).toEqual([]);
      expect(r.course).not.toBeNull();
    }
  });
  it('resolves topic paths to ids', () => {
    const r = validateFile(cs, {}, COURSES);
    expect(r.topicIds[0].length).toBeGreaterThan(0);
  });
  it('a file that is not in the format is refused at once', () => {
    const r = validateFile({ schemaVersion: 1, questions: [] }, {}, COURSES);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0].msg).toMatch(/hevanti-questions/);
  });
  it('finds the same problems as questions.py on a broken file', () => {
    const r = validateFile(bad, {}, COURSES);
    const E = msgs(r, 'error').join('\n'); const W = msgs(r, 'warning').join('\n');
    for (const s of ['שדה לא מוכר', 'batch', 'מקור', 'נושא שלא קיים', 'לא קיים במקצוע', 'רמת קושי', 'ניטרלית', '\\(', 'אי־זוגי',
      'שני רמזים באותה רמה', 'img/a.png', 'ref כפול', 'כותרת', 'ניקוד']) expect(E).toContain(s);
    for (const s of ['רמות הרמזים 1, 1', 'HTML', 'חסרה תשובה סופית', 'בלי שפת תכנות', 'סעיף אחד בלבד', 'מתחיל ב"א."', 'קוד פתרון',
      '\\displaystyle', 'רמות הרמזים 2', 'זהה בתוכן לשאלה q3']) expect(W).toContain(s);
  });
  it('an image that is in the ZIP passes; one over 5MB does not', () => {
    const file = { ...cs, questions: [{ ...cs.questions[0], images: [{ file: 'a.png', alt: 'x' }] }] };
    expect(msgs(validateFile(file, { 'a.png': { size: 10 } }, COURSES), 'error')).toEqual([]);
    expect(msgs(validateFile(file, { 'a.png': { size: 6 * 2 ** 20 } }, COURSES), 'error').join()).toContain('5MB');
  });
  it('images inside a solution (M19): checked against the ZIP, need solution text, and go to the import', () => {
    const q0 = cs.questions[0];
    const file = { ...cs, questions: [{ ...q0, solution: { ...q0.solution, explanation_md: 'הסבר', images: [{ file: 'img/s.png', alt: 'גרף' }] } }] };
    expect(msgs(validateFile(file, { 'img/s.png': { size: 10 } }, COURSES), 'error')).toEqual([]);
    expect(msgs(validateFile(file, {}, COURSES), 'error').join()).toContain('img/s.png');
    const bare = { ...cs, questions: [{ ...q0, solution: { images: [{ file: 'img/s.png', alt: 'גרף' }] } }] };
    expect(msgs(validateFile(bare, { 'img/s.png': { size: 10 } }, COURSES), 'error').join()).toContain('בלי טקסט');
    const { solution: _s, ...q0NoSol } = q0;
    const withParts = { ...cs, questions: [{ ...q0NoSol, parts: [
      { body_md: 'סעיף א', solution: { explanation_md: 'x', images: [{ file: 'img/p.png', alt: 'סקיצה' }] } },
      { body_md: 'סעיף ב', solution: { explanation_md: 'y' } }] }] };
    const images = { 'img/p.png': { size: 10, blob: new Blob(['x'], { type: 'image/png' }), type: 'image/png' } };
    expect(msgs(validateFile(withParts, images, COURSES), 'error')).toEqual([]);
    const a = analyze([{ id: 'f', name: 'f.zip', sha256: 's', data: withParts, images }], COURSES, indexBank([]), [], new Map());
    const items = importItems(a);
    expect(items[0].partSolutionImages[0].map((x) => x.name)).toEqual(['img/p.png']);
    expect(items[0].partSolutionImages[1]).toEqual([]);
    expect(items[0].solutionImages).toEqual([]);
    expect(JSON.stringify(items[0].payload)).not.toContain('img/p.png'); // images are uploaded apart, never in the saved text
  });
  it('a course picked by hand replaces the name in the file', () => {
    const { course_id: _omit, ...rest } = cs; const file = { ...rest, course: 'לא קיים' };
    expect(validateFile(file, {}, COURSES).course).toBeNull();
    expect(validateFile(file, {}, COURSES, { courseOverride: COURSES[0].id }).course).not.toBeNull();
  });
  it('norm matches questions.py', () => {
    expect(norm('  מָתֵמָטִיקָה · 5 יח״ל – א  ')).toBe('מתמטיקה 5 יח"ל - א');
  });
});

describe('payload and duplicates', () => {
  it('builds the editor payload: draft, text by default, batch as a tag, source fields', () => {
    const q = { ref: 'q', title: ' t ', body_md: 'b', difficulty: 'basic', tags: ['a', 'a'] };
    const { question, parts } = buildPayload({ batch: 'my-batch', source: { type: 'exam', name: 'n', year: 2024 } }, q, { courseId: 'c', topicIds: ['t1'] });
    expect(question).toMatchObject({ title: 't', question_type: 'text', status: 'draft', tags: ['a', 'my-batch'], source_type: 'exam', source_exam: 'n', source_year: 2024, topic_ids: ['t1'] });
    expect(parts).toEqual([]);
  });
  it('a question that is already in the bank, or repeats, is left out by default', () => {
    const course = COURSES.find((c) => c.title === cs.course);
    const q0 = cs.questions[0];
    const bank = indexBank([{ id: 'b1', title: 'other', body_md: q0.body_md, course_id: course.id, question_parts: (q0.parts ?? []).map((p, i) => ({ body_md: p.body_md, position: i })) }]);
    const f1 = { id: 'f1', name: 'a.json', sha256: 'x'.repeat(64), data: cs, images: {} };
    const a = analyze([f1], COURSES, bank, [], new Map());
    expect(a[0].questions[0].dup.kind).toBe('bank');
    expect(a[0].questions[0].included).toBe(false);
    const a2 = analyze([f1, { ...f1, id: 'f2', name: 'b.json', sha256: 'y'.repeat(64) }], COURSES, indexBank([]), [], new Map());
    expect(a2[0].questions[0].included).toBe(true);
    expect(a2[1].questions[0].dup.kind).toBe('repeat');
    expect(importItems(a2)).toHaveLength(1);
  });
  it('the teacher can include a duplicate, but not a question with errors', () => {
    const f = { id: 'f', name: 'bad.json', sha256: 'z'.repeat(64), data: bad, images: {} };
    const a = analyze([f], COURSES, indexBank([]), [], new Map([['f:0', true]]));
    expect(a[0].questions[0].included).toBe(false); // errors (and file-level errors) block it
  });
});

describe('the converted Java bank (72 real questions)', () => {
  const files = import.meta.glob('./fixtures/java-bank-*.json', { eager: true, import: 'default' });
  it('both files pass with no errors and no warnings', () => {
    let count = 0;
    for (const data of Object.values(files)) {
      const r = validateFile(data, {}, COURSES);
      expect(msgs(r, 'error')).toEqual([]);
      expect(msgs(r, 'warning')).toEqual([]);
      count += data.questions.length;
    }
    expect(count).toBe(72);
  });
});

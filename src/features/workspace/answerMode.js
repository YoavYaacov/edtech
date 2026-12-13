// Which answer editor a student gets for a question (approved order, no new question type in the database):
//   1. code question                          -> 'code'   (CodeEditor)
//   2. text question in a mathematics course   -> 'math'   (full math editor)
//   3. text question that contains a formula   -> 'math'
//   4. any other text question                 -> 'compact' (compact editor, expandable by hand)
// A formula in the body is NOT required: a verbal geometry question in a maths course still gets the full editor.
//
// The course domain: the database has no subject field. The most stable signals available, in order:
//   - a programming language on the course  => a programming course, never maths;
//   - otherwise the course code / title mention a maths-family subject.
// This is isolated here so that a real `subject` column (if approved) replaces only `courseDomain`.
const MATH_WORDS = /מתמטיקה|אלגברה|גאומטריה|גיאומטריה|חשבון|חדו["״']?א|חשבון דיפרנציאלי|הסתברות|סטטיסטיקה|טריגונומטריה|פיזיקה|\bmath|\bcalculus|\balgebra|\bgeometry/i;

export function courseDomain(course) {
  if (!course) return 'other';
  if (course.programming_language) return 'programming';
  return MATH_WORDS.test(`${course.code ?? ''} ${course.title ?? ''}`) ? 'math' : 'other';
}

export const hasFormula = (body) => /\$\$[\s\S]+?\$\$|\$[^$\n]+\$/.test(body ?? '');

export function answerEditorFor(question, course) {
  if (!question) return 'compact';
  if (question.question_type === 'code') return 'code';
  if (courseDomain(course) === 'math' || hasFormula(question.body_md)) return 'math';
  return 'compact';
}

// kept for existing callers/tests
export const isMathQuestion = (q) => !!q && q.question_type !== 'code' && hasFormula(q.body_md);

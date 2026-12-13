import { workspace as t } from '../../i18n/he';

// The server decides (reveal_hint / reveal_answer / reveal_solution / RLS). This only turns the assignment's
// own settings into a short explanation of when an aid opens, and the server's refusal reason into text.
export const isNewModel = (assignment) => !!assignment?.kind;

export function lockedNote(visibility) {
  return visibility && visibility !== 'open' ? t.lockedNote[visibility] ?? null : null;
}
export function reasonText(reason) {
  return t.revealReason[reason] ?? null;
}

// Student's own progress. "Tried" = any report other than not-tried; "solved" = reported solved.
// These are two different numbers (and neither is correctness).
export function progressStats(questions, progress) {
  const total = questions.length;
  const states = questions.map((q) => progress[q.id]).filter(Boolean);
  return { total, tried: states.length, solved: states.filter((x) => x === 'solved').length };
}

// progress_only + no submission → there is no answer box and no submit box.
export const hasAnswerBox = (assignment) => !isNewModel(assignment) || assignment.response_mode !== 'progress_only';
export const usesAssignmentSubmit = (assignment) => assignment?.kind === 'submission' && assignment.submission_required !== false;

// The teacher's first name for the "ask …" button; never hard-coded. Falls back to a generic label.
export function teacherFirstName(fullName) {
  const first = String(fullName ?? '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/)[0];
  return first || null;
}
export const askLabel = (teacherName) => (teacherName ? t.askTeacherNamed(teacherName) : t.askTeacher);

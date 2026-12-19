import { workspace as t } from '../../i18n/he';

// The server decides (reveal_hint / reveal_answer / reveal_solution / RLS). This only turns the assignment's
// own settings into a short explanation of when an aid opens, and the server's refusal reason into text.
export const isNewModel = (assignment) => !!assignment?.kind;

export function lockedNote(visibility, met = false) {
  if (met) return null;   // the condition already happened (e.g. the assignment was submitted): nothing left to wait for
  return visibility && visibility !== 'open' ? t.lockedNote[visibility] ?? null : null;
}

// Has the student already done what an aid's visibility waits for? Used only to stop showing a
// "will open after…" note that is no longer true; opening itself is still decided by the server.
export function visibilityMet(visibility, { assignmentSubmitted = false, questionSubmitted = false, solved = false } = {}) {
  if (visibility === 'after_submission') return assignmentSubmitted;
  if (visibility === 'after_question_done' || visibility === 'after_part_done') return questionSubmitted;
  if (visibility === 'after_solved') return solved;
  return false;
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

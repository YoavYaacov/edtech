// Settings of the new assignment mechanism (see M5א). The kind only chooses DEFAULTS; every setting stays editable.
// `validateSettings` mirrors the database constraints of M5א-1 so the form never offers a combination the server would refuse.
// DEMO ONLY for now: writing these columns stays closed in the database until M5א-3 (together with M6ב).

export const KINDS = ['submission', 'guided', 'free'];
export const RESPONSE_MODES = ['progress_only', 'final_answer', 'full_solution'];
export const VISIBILITY = ['never', 'after_question_done', 'after_part_done', 'after_submission', 'open'];
export const TRACKING = ['full', 'progress', 'minimal'];

const base = { response_mode: 'final_answer', hints_enabled: true, hints_staged: true, answer_reveal_at: '', solution_reveal_at: '' };
const DEFAULTS = {
  submission: { ...base, submission_required: true, answer_visibility: 'after_submission', solution_visibility: 'after_submission', tracking_level: 'full' },
  guided: { ...base, submission_required: false, answer_visibility: 'after_question_done', solution_visibility: 'after_question_done', tracking_level: 'progress' },
  free: { ...base, response_mode: 'progress_only', hints_staged: false, submission_required: false, answer_visibility: 'open', solution_visibility: 'open', tracking_level: 'minimal' },
};
export const settingsFor = (kind) => ({ kind, ...DEFAULTS[kind] });

// Error codes (the UI maps them to text). Empty list = valid.
export function validateSettings(s) {
  const errors = [];
  if (!KINDS.includes(s.kind)) errors.push('kind');
  if (!RESPONSE_MODES.includes(s.response_mode)) errors.push('response_mode');
  if (!VISIBILITY.includes(s.answer_visibility)) errors.push('answer_visibility');
  if (!VISIBILITY.includes(s.solution_visibility)) errors.push('solution_visibility');
  if (!TRACKING.includes(s.tracking_level)) errors.push('tracking_level');
  if (s.submission_required === false && (s.answer_visibility === 'after_submission' || s.solution_visibility === 'after_submission')) errors.push('needs_submission');
  if (s.answer_reveal_at && s.answer_visibility === 'never') errors.push('answer_date_never');
  if (s.solution_reveal_at && s.solution_visibility === 'never') errors.push('solution_date_never');
  return errors;
}

// Database columns, exactly as M5א-1 defines them ('' date -> null).
export function toColumns(s) {
  const iso = (v) => (v ? new Date(v).toISOString() : null);
  return {
    kind: s.kind, response_mode: s.response_mode, submission_required: !!s.submission_required,
    hints_enabled: !!s.hints_enabled, hints_staged: !!s.hints_enabled && !!s.hints_staged,
    answer_visibility: s.answer_visibility, answer_reveal_at: iso(s.answer_reveal_at),
    solution_visibility: s.solution_visibility, solution_reveal_at: iso(s.solution_reveal_at), tracking_level: s.tracking_level,
  };
}

// Switching the "submission required" off while a visibility still depends on submission: move it to the nearest valid mode.
export function reconcile(s) {
  if (s.submission_required !== false) return s;
  const fix = (v) => (v === 'after_submission' ? 'after_question_done' : v);
  return { ...s, answer_visibility: fix(s.answer_visibility), solution_visibility: fix(s.solution_visibility) };
}

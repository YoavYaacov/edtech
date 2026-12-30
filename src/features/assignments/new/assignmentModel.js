// Settings of the new assignment mechanism (see M5א). The kind only chooses DEFAULTS; every setting stays editable.
// `validateSettings` mirrors the database constraints of M5א-1 so the form never offers a combination the server would refuse.
// Live since 14.12.2026 (M5א-3 opened the columns; M6ב enforces them on the server).

export const KINDS = ['submission', 'guided', 'free'];
export const RESPONSE_MODES = ['progress_only', 'final_answer', 'full_solution'];
// 'after_solved' = after the student reports the question as solved (progress report). Needs server support (M7) before it can run live.
export const VISIBILITY = ['never', 'after_solved', 'after_question_done', 'after_part_done', 'after_submission', 'open'];
export const TRACKING = ['full', 'progress', 'minimal'];

// Approved defaults (decision 10.12). Every one stays editable; the kind is a starting template, not a restriction.
const DEFAULTS = {
  submission: { submission_required: true, response_mode: 'full_solution', tracking_level: 'full', hints_enabled: true, hints_staged: true,
    answer_visibility: 'after_submission', solution_visibility: 'after_submission', allow_late_submission: true },
  guided: { submission_required: false, response_mode: 'progress_only', tracking_level: 'progress', hints_enabled: true, hints_staged: true,
    answer_visibility: 'after_solved', solution_visibility: 'after_solved', allow_late_submission: true },
  free: { submission_required: false, response_mode: 'progress_only', tracking_level: 'minimal', hints_enabled: true, hints_staged: false,
    answer_visibility: 'open', solution_visibility: 'open', allow_late_submission: true },
};
export const DUE_REQUIRED = { submission: true, guided: false, free: false };
export const emptyDates = { due_at: '', answer_reveal_at: '', solution_reveal_at: '' };
// allow_code_run (M20): the Java run button for students, off by default for every kind.
export const settingsFor = (kind) => ({ kind, ...DEFAULTS[kind], allow_code_run: false, ...emptyDates });

// Switching the kind in a form that was already edited: apply the new defaults ONLY to fields the teacher has not touched.
export function applyKind(current, kind, touched = new Set()) {
  const next = { ...current, kind };
  for (const [k, v] of Object.entries(settingsFor(kind))) {
    if (k === 'kind' || k in emptyDates || touched.has(k)) continue;
    next[k] = v;
  }
  return reconcile(next);
}

// Error codes (the UI maps them to text). Empty list = valid.
export function validateSettings(s) {
  const errors = [];
  if (!KINDS.includes(s.kind)) errors.push('kind');
  if (!RESPONSE_MODES.includes(s.response_mode)) errors.push('response_mode');
  if (!VISIBILITY.includes(s.answer_visibility)) errors.push('answer_visibility');
  if (!VISIBILITY.includes(s.solution_visibility)) errors.push('solution_visibility');
  if (!TRACKING.includes(s.tracking_level)) errors.push('tracking_level');
  if (s.submission_required && s.kind === 'submission' && !s.due_at) errors.push('due_required');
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
    due_at: iso(s.due_at), allow_late_submission: s.due_at ? !!s.allow_late_submission : true,
    // sent only when on: before M20 the column does not exist, and an assignment without the switch must still save
    ...(s.allow_code_run ? { allow_code_run: true } : {}),
  };
}

// Switching the "submission required" off while a visibility still depends on submission: move it to the nearest valid mode.
export function reconcile(s) {
  if (s.submission_required !== false) return s;
  const fix = (v) => (v === 'after_submission' ? 'after_question_done' : v);
  return { ...s, answer_visibility: fix(s.answer_visibility), solution_visibility: fix(s.solution_visibility) };
}

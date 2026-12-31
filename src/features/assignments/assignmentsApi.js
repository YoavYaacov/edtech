import { supabase } from '../../lib/supabaseClient';

// ---------- teacher ----------
// Round 6, section I.1: newest first — ordered by created_at (when the
// assignment was created), not updated_at, so editing an old assignment
// (e.g. its due date) never reshuffles it above assignments created later.
// The question count leaves out part rows (M8: a question with parts counts once); before M8 there is no parent_id to filter on.
export async function fetchAssignments() {
  const sel = () => supabase
    .from('assignments')
    .select('id, title, status, due_at, created_at, programming_language, course:courses(id, title, programming_language, course_languages(programming_language)), assignment_students(count), assignment_questions(count)')
    .order('created_at', { ascending: false });
  const r = await sel().is('assignment_questions.parent_id', null);
  if (r.error && (r.error.code === '42703' || r.error.code === 'PGRST100' || /parent_id/i.test(r.error.message ?? ''))) return sel();
  return r;
}

// Default instructions of a brand-new assignment (Round 6, section 7): prefilled in the new-assignment form, editable there.
export const DEFAULT_INSTRUCTIONS_MD = "בהצלחה! 😊 אם משהו לא ברור, תמיד אפשר להתייעץ איתי ולשלוח לי הודעה כאן בצ'אט.";

// Creates a draft in the new model and sends it to the chosen classes. Questions and publishing follow on the assignment page.
export async function createNewModelAssignment(ownerId, { courseId, title, instructions, language, columns, classIds, privateIds = [] }) {
  const row = { owner_id: ownerId, course_id: courseId, title, instructions_md: instructions, ...columns };
  if (language) row.programming_language = language;   // omitted = the server defaults it (single-language / primary)
  if (!row.due_at) delete row.due_at;
  const { data, error } = await supabase.from('assignments').insert(row).select('id').single();
  if (error) return { data: null, error };
  if (classIds.length || privateIds.length) {
    // private students (M12): the server also links the assignment to each one's personal class
    const r = await supabase.rpc('assign_recipients', { p_assignment_id: data.id, p_class_ids: classIds, p_private_ids: privateIds });
    if (r.error || r.data?.ok === false) return { data, error: r.error ?? { message: r.data?.reason ?? 'assign_failed' }, partial: true };
  }
  return { data, error: null };
}

// kind / allow_late_submission / tracking_level / response_mode (M5a-1, M6a): the progress grid's mode and the M22 return-for-correction rule need them.
const ASG_COLS = 'id, title, instructions_md, status, due_at, published_at, closed_at, course_id, programming_language, kind, allow_late_submission, tracking_level, response_mode, course:courses(id, title, programming_language, course_languages(programming_language))';
// allow_code_run exists only after M20; before it the same query without the column (the switch is then hidden).
export async function fetchAssignment(id) {
  const sel = (cols) => supabase.from('assignments').select(cols).eq('id', id).maybeSingle();
  const r = await sel(`${ASG_COLS}, allow_code_run`);
  if (r.error && (r.error.code === '42703' || /allow_code_run/i.test(r.error.message ?? ''))) return sel(ASG_COLS);
  return r;
}

export function updateAssignment(id, patch) {
  return supabase.from('assignments').update(patch).eq('id', id);
}

export function deleteAssignment(id) {
  return supabase.from('assignments').delete().eq('id', id).select('id');
}

// parent_id / part_label / points exist only after M8; before it the old column list is used unchanged.
// body_md: the frozen text of a published row; question.body_md (+ its parts): the bank text of a draft row (shown to the teacher).
export async function fetchAssignmentQuestions(assignmentId) {
  const sel = (extra, qExtra) => supabase.from('assignment_questions')
    .select(`id, question_id, position, hint_policy, solution_policy, title, body_md, question_type, hint_count, has_solution, snapshot_at${extra},
             question:questions(id, title, body_md, status, updated_at, question_type, question_hints(count)${qExtra})`)
    .eq('assignment_id', assignmentId)
    .order('position', { ascending: true });
  const r = await sel(', parent_id, part_label, points', ', question_parts(label, body_md, position)');
  if (r.error && (r.error.code === '42703' || r.error.code === 'PGRST200' || /parent_id|part_label|points|question_parts/i.test(r.error.message ?? ''))) return sel('', '');
  return r;
}

export function addAssignmentQuestion(assignmentId, questionId, position) {
  return supabase.from('assignment_questions').insert({ assignment_id: assignmentId, question_id: questionId, position });
}

// Undo of a removal (Yoav 31.12): the same question back with the same hint and solution settings. Returns the new row's id.
export function restoreAssignmentQuestion(assignmentId, { questionId, position, hintPolicy, solutionPolicy }) {
  return supabase.from('assignment_questions')
    .insert({ assignment_id: assignmentId, question_id: questionId, position, hint_policy: hintPolicy, solution_policy: solutionPolicy })
    .select('id').single();
}

export function removeAssignmentQuestion(id) {
  return supabase.from('assignment_questions').delete().eq('id', id);
}

export function updateAssignmentQuestion(id, patch) {
  return supabase.from('assignment_questions').update(patch).eq('id', id);
}

export async function reorderAssignmentQuestions(orderedIds, currentPositions) {
  for (let i = 0; i < orderedIds.length; i++) {
    if (currentPositions.get(orderedIds[i]) !== i + 1) {
      const { error } = await updateAssignmentQuestion(orderedIds[i], { position: i + 1 });
      if (error) return { error };
    }
  }
  return { error: null };
}

// reopened_at / submitted_by exist only after M25; before it the same query without them.
export async function fetchRecipients(assignmentId) {
  const sel = (extra) => supabase.from('assignment_students').select(`student_id, submitted_at${extra}, student:profiles(id, full_name)`).eq('assignment_id', assignmentId);
  const r = await sel(', reopened_at, submitted_by');
  if (r.error && (r.error.code === '42703' || /reopened_at|submitted_by/i.test(r.error.message ?? ''))) return sel('');
  return r;
}

export function addRecipient(assignmentId, studentId) {
  return supabase.from('assignment_students').insert({ assignment_id: assignmentId, student_id: studentId });
}

// Returns the deleted rows: empty when RLS refused (student already started).
export function removeRecipient(assignmentId, studentId) {
  return supabase.from('assignment_students').delete()
    .eq('assignment_id', assignmentId).eq('student_id', studentId).select('student_id');
}

// Classes on an existing assignment (Yoav 23.12: an assignment made with the quick "new assignment" had no way to reach a class).
export function fetchAssignmentClasses(assignmentId) {
  return supabase.from('assignment_classes').select('class_id').eq('assignment_id', assignmentId);
}
// Links a class and makes its current members recipients. Calling it again for a linked class adds members who joined since.
export const assignClass = (assignmentId, classId) =>
  supabase.rpc('assign_recipients', { p_assignment_id: assignmentId, p_class_ids: [classId], p_private_ids: [] });
// Draft only: unlinks the class and takes back the members it added (those not reached through another linked class).
export async function unassignClass(assignmentId, classId, memberIds, keepIds = []) {
  const r = await supabase.from('assignment_classes').delete().eq('assignment_id', assignmentId).eq('class_id', classId);
  if (r.error) return r;
  const drop = memberIds.filter((id) => !keepIds.includes(id));
  if (!drop.length) return { error: null };
  return supabase.from('assignment_students').delete().eq('assignment_id', assignmentId).in('student_id', drop);
}

export const publishAssignment = (id) => supabase.rpc('publish_assignment', { p_assignment_id: id });
export const unpublishAssignment = (id) => supabase.rpc('unpublish_assignment', { p_assignment_id: id });
export const setAssignmentClosed = (id, closed) =>
  supabase.rpc('set_assignment_closed', { p_assignment_id: id, p_closed: closed });

// Progress: answers + reveals of this assignment (RLS: owner only).
export async function fetchProgress(aqIds) {
  if (aqIds.length === 0) return { data: { answers: [], reveals: [] }, error: null };
  const [a, r] = await Promise.all([
    supabase.from('answers')
      .select('id, assignment_question_id, student_id, status, draft_saved_at, submitted_at')
      .in('assignment_question_id', aqIds),
    supabase.from('question_reveals')
      .select('assignment_question_id, student_id, kind, level, revealed_at')
      .in('assignment_question_id', aqIds),
  ]);
  if (a.error || r.error) return { data: null, error: a.error || r.error };
  // self-reported progress (M13): the table does not exist before it → treated as "no reports", never an error
  const g = await supabase.from('assignment_progress').select('assignment_question_id, student_id, state').in('assignment_question_id', aqIds);
  const reports = g.error ? [] : (g.data ?? []);
  // which answers already have at least one submission (→ the cell links to the review screen)
  const ids = (a.data ?? []).map((x) => x.id);
  // ...and which of them the teacher already started checking (any feedback row, draft or sent): M22 refuses a reopen then
  const s = ids.length ? await supabase.from('answer_submissions').select('answer_id, feedback(id)').in('answer_id', ids) : { data: [] };
  if (s.error) return { data: null, error: s.error };
  const hasFeedback = (x) => (Array.isArray(x.feedback) ? x.feedback.length > 0 : Boolean(x.feedback));
  const studentOf = new Map((a.data ?? []).map((x) => [x.id, x.student_id]));
  const reviewStartedStudentIds = [...new Set(s.data.filter(hasFeedback).map((x) => studentOf.get(x.answer_id)).filter(Boolean))];
  return { data: { answers: a.data ?? [], reveals: r.data ?? [], reports, submittedAnswerIds: [...new Set(s.data.map((x) => x.answer_id))], reviewStartedStudentIds }, error: null };
}

// M22: the owner teacher reopens a whole-assignment submission before checking starts (answers go back to draft).
export const reopenSubmission = (assignmentId, studentId) =>
  supabase.rpc('reopen_submission', { p_assignment_id: assignmentId, p_student_id: studentId });
// M25: the owner teacher submits a reopened submission on the student's behalf, with the answers as they are now.
export const teacherSubmitForStudent = (assignmentId, studentId) =>
  supabase.rpc('teacher_submit_for_student', { p_assignment_id: assignmentId, p_student_id: studentId });

// Draft builder: which questions block publishing in this assignment's language, which recipients study another one.
export const fetchAssignmentLanguageStatus = (id) => supabase.rpc('assignment_language_status', { p_assignment_id: id });

// C3: clone an assignment into ANOTHER programming language of the course. Always a new DRAFT, no recipients, nothing of the source changes.
// Preflight tells (without writing anything) whether every question has content in the target language.
export const assignmentClonePreflight = (id, language) =>
  supabase.rpc('assignment_clone_preflight', { p_source_id: id, p_target_language: language });
export const cloneAssignmentToLanguage = (id, language, title) =>
  supabase.rpc('clone_assignment_to_language', { p_source_id: id, p_target_language: language, p_title: title || null });

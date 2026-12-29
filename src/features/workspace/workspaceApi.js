import { teacherFirstName } from './aids';
import { supabase } from '../../lib/supabaseClient';
import { leafRows } from '../../lib/questionParts';

// Student side. RLS returns only published/closed assignments assigned to
// the caller, and only hints/solutions that were revealed to the caller.

const MY_A = (aq) => `id, title, status, due_at, published_at, course_id, course:courses(title), assignment_questions(${aq})`;
export async function fetchMyAssignments() {
  const list = (cols) => supabase.from('assignments').select(MY_A(cols)).order('published_at', { ascending: false });
  const [first, ans] = await Promise.all([list('id, parent_id'), supabase.from('answers').select('assignment_question_id, status')]);
  // parent_id exists only after M8; before it every row is a plain question
  const a = missingColumn(first.error) ? await list('id') : first;
  if (a.error || ans.error) return { data: null, error: a.error || ans.error };
  const status = new Map((ans.data ?? []).map((x) => [x.assignment_question_id, x.status]));
  const data = (a.data ?? []).map((x) => {
    const ids = leafRows(x.assignment_questions).map((q) => q.id); // a question with parts counts its parts, not its stem
    return {
      ...x,
      total: ids.length,
      submitted: ids.filter((id) => status.get(id) === 'submitted').length,
      started: ids.some((id) => status.has(id)),
    };
  });
  return { data, error: null };
}

// The new-model columns exist only after the migrations (M5א-1, M6א, M13). Until then the same query without them
// keeps the live app working unchanged: an "undefined column" error (42703) falls back to the old column list.
const A_OLD = 'id, title, instructions_md, status, due_at, course_id, course:courses(title, code, programming_language)';
const A_NEW = `${A_OLD}, kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level, allow_late_submission`;
const A_RUN = `${A_NEW}, allow_code_run`; // M20: the teacher's "allow running Java" switch
const Q_OLD = 'id, position, title, body_md, question_type, programming_language, starter_code, hint_count, has_solution, hint_policy, solution_policy';
const Q_NEW = `${Q_OLD}, has_final_answer`;
const Q_PARTS = `${Q_NEW}, parent_id, part_label, points`; // M8
const missingColumn = (e) => e && (e.code === '42703' || /column .* does not exist/i.test(e.message ?? ''));

export async function fetchWorkspace(assignmentId) {
  let a = await supabase.from('assignments').select(A_RUN).eq('id', assignmentId).maybeSingle();
  if (missingColumn(a.error)) a = await supabase.from('assignments').select(A_NEW).eq('id', assignmentId).maybeSingle();
  if (missingColumn(a.error)) a = await supabase.from('assignments').select(A_OLD).eq('id', assignmentId).maybeSingle();
  if (a.error || !a.data) return { data: null, error: a.error };
  const qs = (cols) => supabase.from('assignment_questions').select(cols).eq('assignment_id', assignmentId).order('position', { ascending: true });
  let q = await qs(Q_PARTS);
  if (missingColumn(q.error)) q = await qs(Q_NEW);
  if (missingColumn(q.error)) q = await qs(Q_OLD);
  if (q.error) return { data: null, error: q.error };
  const ids = q.data.map((x) => x.id);
  // new tables: absent before M13 → treated as empty, never an error for the student
  const optional = async (p) => { const r = await p; return r.error ? { data: [], error: null } : r; };
  const [ans, hints, sols, finals, progress] = await Promise.all([
    supabase.from('answers').select('id, assignment_question_id, content, status, draft_saved_at, submitted_at').in('assignment_question_id', ids),
    supabase.from('assignment_question_hints').select('assignment_question_id, level, content_md').in('assignment_question_id', ids),
    supabase.from('assignment_question_solutions').select('assignment_question_id, solution_code, explanation_md').in('assignment_question_id', ids),
    optional(supabase.from('assignment_question_answers').select('assignment_question_id, content_md').in('assignment_question_id', ids)),
    optional(supabase.from('assignment_progress').select('assignment_question_id, state').in('assignment_question_id', ids)),
  ]);
  // the student may read his own teachers' profiles (RLS); one teacher → the first name is used on the "ask …" button, otherwise a generic label
  const tp = await supabase.from('profiles').select('id, full_name, role').eq('role', 'teacher');
  const teachers = tp.error ? [] : (tp.data ?? []);
  const teacherName = teachers.length === 1 ? teacherFirstName(teachers[0].full_name) : null;
  const error = ans.error || hints.error || sols.error;
  if (error) return { data: null, error };
  // own attempts + feedback; RLS returns only RELEASED feedback, never notes or tags
  const answerIds = ans.data.map((x) => x.id);
  const mine = await supabase.from('assignment_students').select('submitted_at').eq('assignment_id', assignmentId).maybeSingle();
  const mySubmittedAt = mine.error ? null : (mine.data?.submitted_at ?? null);
  const subs = answerIds.length
    ? await supabase.from('answer_submissions')
      .select('answer_id, attempt_number, feedback(verdict, message_md, released_at, return_for_revision)')
      .in('answer_id', answerIds)
    : { data: [] };
  if (subs.error) return { data: null, error: subs.error };
  return { data: { assignment: a.data, questions: q.data, answers: ans.data, hints: hints.data, solutions: sols.data, mySubmittedAt, teacherName, finals: finals.data ?? [], progress: progress.data ?? [], submissions: subs.data }, error: null };
}

export const saveAnswer = (aqId, content) =>
  supabase.rpc('save_answer', { p_assignment_question_id: aqId, p_content: content });
// M15 + M18: work-process counters (numbers only, never content). See useAnswerActivity.
export const recordAnswerActivity = ({ aqId, opened, active, pastes, chars, max, typed = 0, q = 0, app = 0, ec = 0, ech = 0, emax = 0, kept = null, rc = 0, rmax = 0 }) =>
  supabase.rpc('record_answer_activity_v2', {
    p_assignment_question_id: aqId, p_opened: !!opened, p_active_seconds: Math.round(active),
    p_paste_count: pastes, p_pasted_chars: chars, p_max_paste_chars: max,
    p_typed_chars: Math.round(typed), p_q_paste_chars: q, p_app_paste_chars: app,
    p_ext_paste_count: ec, p_ext_pasted_chars: ech, p_ext_max_paste_chars: emax,
    p_ext_kept_chars: kept, p_return_paste_count: rc, p_return_paste_max_chars: rmax,
  });
// M18: the answer text over time, for the teacher's replay (the server keeps at most one every 20 s, only on change).
export const recordAnswerSnapshot = ({ aqId, content }) =>
  supabase.rpc('record_answer_snapshot', { p_assignment_question_id: aqId, p_content: content });
export const submitAnswer = (aqId) => supabase.rpc('submit_answer', { p_assignment_question_id: aqId });
export const revealHint = (aqId) => supabase.rpc('reveal_hint', { p_assignment_question_id: aqId });
export const revealSolution = (aqId) => supabase.rpc('reveal_solution', { p_assignment_question_id: aqId });

export const fetchHints = (aqId) =>
  supabase.from('assignment_question_hints').select('assignment_question_id, level, content_md').eq('assignment_question_id', aqId);
export const fetchSolution = (aqId) =>
  supabase.from('assignment_question_solutions').select('assignment_question_id, solution_code, explanation_md').eq('assignment_question_id', aqId);

export const revealAnswer = (aqId) => supabase.rpc('reveal_answer', { p_assignment_question_id: aqId });
export const reportProgress = (aqId, state) => supabase.rpc('report_progress', { p_assignment_question_id: aqId, p_state: state });
export const fetchFinalAnswer = (aqId) =>
  supabase.from('assignment_question_answers').select('assignment_question_id, content_md').eq('assignment_question_id', aqId);
export const submitAssignmentRpc = (assignmentId, confirmPartial) =>
  supabase.rpc('submit_assignment', { p_assignment_id: assignmentId, p_confirm_partial: !!confirmPartial });

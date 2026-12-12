import { supabase } from '../../lib/supabaseClient';
import { requestAiVariant } from './aiVariantClient';

export const LIST_LIMIT = 200;

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// filters: { courseId, topicIds[], difficulty, sourceType, status ('active' | value | ''), search }
export function fetchQuestions(filters) {
  const withTopics = filters.topicIds?.length > 0;
  let q = supabase
    .from('questions')
    .select(`id, title, course_id, difficulty, source_type, source_year, source_exam, status, question_type, updated_at, programming_language, is_language_neutral, question_variants(programming_language)${
      withTopics ? ', question_topics!inner(topic_id)' : ''}`)
    .order('updated_at', { ascending: false })
    .limit(LIST_LIMIT);

  if (filters.courseId) q = q.eq('course_id', filters.courseId);
  if (withTopics) q = q.in('question_topics.topic_id', filters.topicIds);
  if (filters.difficulty) q = q.eq('difficulty', filters.difficulty);
  if (filters.sourceType) q = q.eq('source_type', filters.sourceType);
  if (filters.status === 'active') q = q.neq('status', 'archived');
  else if (filters.status) q = q.eq('status', filters.status);
  if (filters.search?.trim()) q = q.ilike('title', `%${escapeLike(filters.search.trim())}%`);
  return q;
}

// Question picker (M4): one PAGE of questions with their body and topic ids, plus the exact total, so the whole bank is
// never loaded. Same filters as fetchQuestions; `excludeIds` hides questions already in the assignment.
export const PICKER_PAGE = 20;
export function fetchPickerPage(filters, from = 0, size = PICKER_PAGE) {
  const withTopics = filters.topicIds?.length > 0;
  let q = supabase
    .from('questions')
    .select(`id, title, body_md, difficulty, source_type, source_year, status, question_type, updated_at, question_topics(topic_id)${
      withTopics ? ', topic_filter:question_topics!inner(topic_id)' : ''}`, { count: 'exact' })
    .order('updated_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, from + size - 1);
  if (filters.courseId) q = q.eq('course_id', filters.courseId);
  if (withTopics) q = q.in('topic_filter.topic_id', filters.topicIds);
  if (filters.difficulty) q = q.eq('difficulty', filters.difficulty);
  if (filters.status === 'active') q = q.neq('status', 'archived');
  if (filters.excludeIds?.length) q = q.not('id', 'in', `(${filters.excludeIds.join(',')})`);
  if (filters.search?.trim()) q = q.ilike('title', `%${escapeLike(filters.search.trim())}%`);
  return q;
}

// R1B-3: does the course already hold code/tracing questions? Used (with the course's own language settings) to decide
// whether the "programming language" field is relevant. Head-only count query, no rows are transferred.
export async function courseHasCodeQuestions(courseId) {
  if (!courseId) return { data: false, error: null };
  const { count, error } = await supabase.from('questions').select('id', { count: 'exact', head: true })
    .eq('course_id', courseId).neq('question_type', 'text');
  return { data: (count ?? 0) > 0, error };
}

// final_answer_md exists only after M13; before it the old column list keeps the editor working unchanged.
export async function fetchQuestion(questionId) {
  const sel = (cols) => supabase.from('questions')
    .select(`*, question_topics(topic_id), question_hints(level, content_md),
             question_solutions(${cols}), question_teacher_notes(notes_md)`)
    .eq('id', questionId).maybeSingle();
  const r = await sel('solution_code, explanation_md, final_answer_md');
  if (r.error && (r.error.code === '42703' || /final_answer_md/i.test(r.error.message ?? ''))) return sel('solution_code, explanation_md');
  return r;
}

// Is the separate "final answer" field available in this database yet? (false until M13 is applied)
export async function probeFinalAnswerField() {
  const { error } = await supabase.from('question_solutions').select('final_answer_md').limit(0);
  return { data: !error, error: null };
}

export async function fetchActiveQuestionCount() {
  const { count, error } = await supabase
    .from('questions')
    .select('id', { count: 'exact', head: true })
    .neq('status', 'archived');
  return { data: count ?? 0, error };
}

// Atomic save (question + topics + hints + solution + notes) via RPC.
export function saveQuestion(payload) {
  return supabase.rpc('save_question', { p: payload });
}

// ---- language variants (owner-only; never student-readable) ----
export function fetchQuestionVariants(questionId) {
  return supabase.from('question_variants')
    .select('id, programming_language, body_md, starter_code, solution_code, explanation_md, hints, origin, updated_at')
    .eq('question_id', questionId);
}

// v: { language, body_md, starter_code, solution_code, explanation_md, hints? }
export function saveQuestionVariant(questionId, v) {
  return supabase.rpc('save_question_variant', {
    p: {
      question_id: questionId, programming_language: v.language, body_md: v.body_md ?? '',
      starter_code: v.starter_code ?? '', solution_code: v.solution_code ?? '', explanation_md: v.explanation_md ?? '',
      hints: v.hints ?? null, origin: v.origin ?? 'manual',
    },
  });
}

export function deleteQuestionVariant(variantId) {
  return supabase.from('question_variants').delete().eq('id', variantId);
}

// ---- AI-proposed variant (C2) ----
// Asks the ai-variant Edge Function for a PROPOSAL. Nothing is saved by this call.
export function requestQuestionVariantProposal(questionId, targetLanguage, opts) {
  return requestAiVariant(supabase, questionId, targetLanguage, opts);
}

// Best-effort audit of what the teacher did with the proposal: 'saved' | 'saved_edited' | 'discarded'. Never blocks the UI.
export async function recordAiVariantAction(runId, action) {
  if (!runId) return;
  try { await supabase.rpc('set_ai_variant_run_action', { p_run_id: runId, p_action: action }); } catch { /* audit only */ }
}

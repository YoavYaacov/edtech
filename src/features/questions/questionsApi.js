import { supabase } from '../../lib/supabaseClient';
import { requestAiVariant } from './aiVariantClient';

export const LIST_LIMIT = 200;

// M8: how many parts a listed question has (0 for an ordinary question), from the embedded question_parts(count).
export const partCountOf = (q) => q?.question_parts?.[0]?.count ?? 0;

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// filters: { courseId, topicIds[], difficulty, sourceType, status ('active' | value | ''), search }
export function fetchQuestions(filters) {
  const withTopics = filters.topicIds?.length > 0;
  let q = supabase
    .from('questions')
    .select(`id, title, course_id, difficulty, source_type, source_year, source_exam, status, question_type, updated_at, programming_language, is_language_neutral, question_variants(programming_language), question_parts(count)${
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
function pickerQuery(filters, { head = false } = {}) {
  const withTopics = filters.topicIds?.length > 0;
  let q = supabase
    .from('questions')
    .select(head ? `id${withTopics ? ', topic_filter:question_topics!inner(topic_id)' : ''}`
      : `id, title, body_md, difficulty, source_type, source_year, status, question_type, updated_at, question_topics(topic_id), question_parts(count)${
        withTopics ? ', topic_filter:question_topics!inner(topic_id)' : ''}`, head ? { count: 'exact', head: true } : { count: 'exact' });
  if (filters.courseId) q = q.eq('course_id', filters.courseId);
  if (withTopics) q = q.in('topic_filter.topic_id', filters.topicIds);
  if (filters.difficulty) q = q.eq('difficulty', filters.difficulty);
  if (filters.status === 'active') q = q.neq('status', 'archived');
  if (filters.excludeIds?.length) q = q.not('id', 'in', `(${filters.excludeIds.join(',')})`);
  if (filters.search?.trim()) q = q.ilike('title', `%${escapeLike(filters.search.trim())}%`);
  return q;
}
const recentFirst = (q) => q.order('updated_at', { ascending: false }).order('id', { ascending: true });

// Easiest first: the order of the difficulty levels, not the alphabet (difficulty is plain text in the database).
export const DIFFICULTY_ORDER = ['basic', 'intermediate', 'advanced', 'bagrut', 'bagrut_exam'];

// Which slices of which difficulty make up the page [from, from + size) when the levels are laid end to end.
// counts: [{ difficulty, count }] in DIFFICULTY_ORDER → [{ difficulty, from, to }] (inclusive `to`, for .range()).
export function planDifficultyPage(counts, from, size) {
  const out = []; let skip = from; let need = size;
  for (const { difficulty, count } of counts) {
    if (need <= 0) break;
    if (skip >= count) { skip -= count; continue; }
    const take = Math.min(count - skip, need);
    out.push({ difficulty, from: skip, to: skip + take - 1 });
    need -= take; skip = 0;
  }
  return out;
}

// sort: 'difficulty' (default: basic → bagrut, newest first inside each level) | 'recent' (last updated first).
// The difficulty order is built from one count per level plus the slices this page needs, so it stays server-paged
// and needs no database change.
export async function fetchPickerPage(filters, from = 0, size = PICKER_PAGE) {
  if (filters.sort === 'recent' || filters.difficulty) return recentFirst(pickerQuery(filters)).range(from, from + size - 1);
  const heads = await Promise.all(DIFFICULTY_ORDER.map((d) => pickerQuery({ ...filters, difficulty: d }, { head: true })));
  const failed = heads.find((r) => r.error);
  if (failed) return { data: null, error: failed.error, count: null };
  const counts = DIFFICULTY_ORDER.map((d, i) => ({ difficulty: d, count: heads[i].count ?? 0 }));
  const total = counts.reduce((a, c) => a + c.count, 0);
  const slices = planDifficultyPage(counts, from, size);
  const parts = await Promise.all(slices.map((sl) => recentFirst(pickerQuery({ ...filters, difficulty: sl.difficulty })).range(sl.from, sl.to)));
  const bad = parts.find((r) => r.error);
  if (bad) return { data: null, error: bad.error, count: null };
  return { data: parts.flatMap((r) => r.data ?? []), error: null, count: total };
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

// ---- multi-part questions (M8) ----
// Is question_parts in this database yet? (false until M8 is applied; the parts section stays hidden)
export async function probeQuestionParts() {
  const { error } = await supabase.from('question_parts').select('id').limit(0);
  return { data: !error, error: null };
}

const PART_COLS = 'id, position, label, body_md, points, question_part_hints(level, content_md), question_part_solutions(solution_code, explanation_md, final_answer_md), question_part_images(id, path, alt_text, width, height, position, mime_type)';
// withSolutionImages: M19 is in this database (the relation is asked for only then, so an older database still answers)
export async function fetchQuestionParts(questionId, withSolutionImages = false) {
  const cols = withSolutionImages ? `${PART_COLS}, question_part_solution_images(id, path, alt_text, width, height, position, mime_type)` : PART_COLS;
  const { data, error } = await supabase.from('question_parts')
    .select(cols)
    .eq('question_id', questionId)
    .order('position');
  return { data: data ?? [], error };
}

// Saves the whole list in one call: parts missing from the list are removed, the order is the list's order.
export async function saveQuestionParts(questionId, parts) {
  const { data, error } = await supabase.rpc('save_question_parts', { p_question_id: questionId, p_parts: parts });
  if (error) return { data: null, error };
  if (!data?.ok) return { data: null, error: { message: data?.reason ?? 'save_failed' } };
  return { data, error: null };
}

// Bank header: how many questions each subject holds (not archived), and how many of them are ready.
// Exact counts with head requests, two per subject, so the number is right however big the bank grows.
export async function fetchCourseQuestionCounts(courseIds) {
  const head = (courseId, ready) => {
    let q = supabase.from('questions').select('id', { count: 'exact', head: true }).eq('course_id', courseId);
    q = ready ? q.eq('status', 'ready') : q.neq('status', 'archived');
    return q;
  };
  const res = await Promise.all(courseIds.flatMap((id) => [head(id, false), head(id, true)]));
  const error = res.find((r) => r.error)?.error;
  if (error) return { data: null, error };
  return { data: new Map(courseIds.map((id, i) => [id, { total: res[2 * i].count ?? 0, ready: res[2 * i + 1].count ?? 0 }])), error: null };
}

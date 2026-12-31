import { supabase } from '../../lib/supabaseClient';

// Live lesson (M28). Every read and write is a SECURITY DEFINER function: the class's teacher manages, the class's
// students read only what is broadcast (never a draft lesson, never a starting point, never what was typed while paused).
export const fetchLiveState = (lessonId) => supabase.rpc('live_state', { p_lesson_id: lessonId });
export const fetchLiveList = (classId) => supabase.rpc('live_list', { p_class_id: classId });
export const createLive = ({ classId, title, language, code, status = 'live', from = null, itemTitle = null }) =>
  supabase.rpc('live_create', { p_class_id: classId, p_title: title ?? '', p_language: language, p_code: code ?? '', p_status: status, p_from: from, p_item_title: itemTitle });
export const setLiveStatus = (lessonId, status) => supabase.rpc('live_set_status', { p_lesson_id: lessonId, p_status: status });
export const setLiveTitle = (lessonId, title) => supabase.rpc('live_set_title', { p_lesson_id: lessonId, p_title: title });
export const addLiveItem = (lessonId, { title, language, code }) =>
  supabase.rpc('live_add_item', { p_lesson_id: lessonId, p_title: title ?? '', p_language: language, p_code: code ?? '' });
export const duplicateLiveItem = (itemId, title) => supabase.rpc('live_duplicate_item', { p_item_id: itemId, p_title: title });
export const updateLiveItem = (itemId, { title = null, language = null }) =>
  supabase.rpc('live_update_item', { p_item_id: itemId, p_title: title, p_language: language });
export const reorderLiveItems = (lessonId, ids) => supabase.rpc('live_reorder_items', { p_lesson_id: lessonId, p_ids: ids });
export const deleteLiveItem = (itemId) => supabase.rpc('live_delete_item', { p_item_id: itemId });
export const setLiveActive = (lessonId, itemId) => supabase.rpc('live_set_active', { p_lesson_id: lessonId, p_item_id: itemId });
export const pushLiveCode = (itemId, code, atLine, highlight, patch = null) =>
  supabase.rpc('live_push', { p_item_id: itemId, p_code: code, p_at_line: atLine ?? null, p_highlight: highlight ?? null, p_patch: patch });
export const pushLiveRun = (itemId, run) => supabase.rpc('live_push_run', { p_item_id: itemId, p_run: run });
export const setLiveBase = (itemId, code) => supabase.rpc('live_set_base', { p_item_id: itemId, p_code: code });
export const deleteLiveDraft = (lessonId) => supabase.rpc('live_delete_draft', { p_lesson_id: lessonId });
export const deleteLive = (lessonId) => supabase.rpc('live_delete', { p_lesson_id: lessonId });

// Starter code from the question bank: ONLY starter_code (never a solution, explanation or hint), from the variant in
// the lesson's language when there is one. Teachers read their own questions (RLS: owner).
export async function fetchCodeQuestions(courseId) {
  return supabase.from('questions').select('id, title, programming_language, is_language_neutral, updated_at')
    .eq('course_id', courseId).eq('question_type', 'code').neq('status', 'archived').order('updated_at', { ascending: false }).limit(300);
}
export async function fetchQuestionStarter(questionId, language) {
  const [{ data: q, error }, { data: vars }] = await Promise.all([
    supabase.from('questions').select('title, programming_language, starter_code').eq('id', questionId).maybeSingle(),
    supabase.from('question_variants').select('programming_language, starter_code').eq('question_id', questionId),
  ]);
  if (error || !q) return { data: null, error: error ?? new Error('not_found') };
  const variant = (vars ?? []).find((v) => v.programming_language === language);
  return { data: { title: q.title, code: variant?.starter_code ?? q.starter_code ?? '', language: variant ? language : (q.programming_language || language) }, error: null };
}

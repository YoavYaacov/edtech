// Database calls for importing question files. Every write goes through the RPCs of migration M14, which save each
// question with the editor's own save_question / save_question_parts under the teacher's row-level security.
import { supabase } from '../../lib/supabaseClient';
import { fetchCourses, fetchTopics } from '../content/contentApi';

// Is M14 in this database yet? Until it is, the page still checks and previews files but cannot import them.
export async function probeImportTables() {
  try {
    const { error } = await supabase.from('question_import_batches').select('id').limit(0);
    return { data: !error, error: null };
  } catch { return { data: false, error: null }; }
}

// The teacher's courses with their topics (archived courses included: an old file may name one).
export async function fetchCoursesWithTopics() {
  const { data: courses, error } = await fetchCourses();
  if (error) return { data: null, error };
  const out = [];
  for (const c of courses ?? []) {
    const { data: topics, error: e } = await fetchTopics(c.id);
    if (e) return { data: null, error: e };
    out.push({ id: c.id, title: c.title, programming_language: c.programming_language ?? null, is_archived: !!c.is_archived, topics: topics ?? [] });
  }
  return { data: out, error: null };
}

// Questions already in the bank of these courses (not archived), for the duplicate check. Read only.
export async function fetchBankQuestions(courseIds) {
  if (!courseIds.length) return { data: [], error: null };
  const rows = []; const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('questions')
      .select('id, title, body_md, course_id, status, question_parts(body_md, position)')
      .in('course_id', courseIds).neq('status', 'archived')
      .order('id').range(from, from + PAGE - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return { data: rows, error: null };
}

// Files (by the sha256 of their JSON) that were already imported, with when.
export async function fetchImportedFiles(shas) {
  if (!shas.length) return { data: [], error: null };
  const { data, error } = await supabase.from('question_import_items')
    .select('file_sha256, ref, created_at, batch_id').in('file_sha256', shas);
  return { data: data ?? [], error };
}

export function fetchBatches() {
  return supabase.from('question_import_batches')
    .select('id, label, files, planned_count, status, created_at, finished_at, undone_at, undo_report, question_import_items(count)')
    .order('created_at', { ascending: false }).limit(30);
}

const call = async (name, args) => {
  const { data, error } = await supabase.rpc(name, args);
  if (error) return { data: null, error };
  if (data && data.ok === false) return { data, error: { message: data.reason ?? 'refused', reason: data.reason } };
  return { data, error: null };
};

export const startBatch = (id, label, files, planned) => call('start_question_import_batch', { p_batch_id: id, p_label: label, p_files: files, p_planned: planned });
export const importItem = (batchId, sha, ref, question, parts) => call('import_question_item', { p_batch_id: batchId, p_file_sha256: sha, p_ref: ref, p_question: question, p_parts: parts });
export const finishBatch = (id) => call('finish_question_import_batch', { p_batch_id: id });
export const undoBatch = (id) => call('undo_question_import_batch', { p_batch_id: id });
export const restoreBatch = (id) => call('restore_question_import_batch', { p_batch_id: id });

export async function currentUserId() {
  const { data } = await supabase.auth.getUser();
  return data?.user?.id ?? null;
}

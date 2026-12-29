import { supabase } from '../../lib/supabaseClient';
import { isDemoActive } from '../../demo/demoMode';

// Question images (M7). Everything here is optional: until the M7 migration is applied the tables do not exist, so
// the probe returns false and the UI shows nothing. Files live in the private bucket; the browser only ever gets
// short-lived signed URLs.
export const IMAGES_BUCKET = 'question-images';
export const MAX_IMAGES = 3;

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (Math.random() * 16 >> (c / 4))).toString(16)));

export async function probeQuestionImages() {
  if (!supabase) return { data: false, error: null };
  try {
    const { error } = await supabase.from('question_images').select('id').limit(0);
    return { data: !error, error: null };
  } catch { return { data: false, error: null }; }
}

export function fetchQuestionImages(questionId) {
  return supabase.from('question_images').select('id, path, alt_text, width, height, position, mime_type')
    .eq('question_id', questionId).order('position', { ascending: true });
}

// What the student sees (and the owning teacher on the review page): the copy taken when the assignment was published.
// Missing table or no access → simply no images.
export async function fetchAssignmentQuestionImages(aqId) {
  if (!supabase) return { data: [], error: null };
  try {
    const r = await supabase.from('assignment_question_images').select('path, alt_text, width, height, position')
      .eq('assignment_question_id', aqId).order('position', { ascending: true });
    return { data: r.error ? [] : (r.data ?? []), error: null };
  } catch { return { data: [], error: null }; }
}

// ---- images inside solutions (M19): same bucket and files, their own rows; the student sees them only with the solution ----
export async function probeSolutionImages() {
  if (!supabase) return { data: false, error: null };
  try {
    const { error } = await supabase.from('question_solution_images').select('id').limit(0);
    return { data: !error, error: null };
  } catch { return { data: false, error: null }; }
}

export function fetchQuestionSolutionImages(questionId) {
  return supabase.from('question_solution_images').select('id, path, alt_text, width, height, position, mime_type')
    .eq('question_id', questionId).order('position', { ascending: true });
}

// The published copy. Row-level security returns rows only once the solution itself is open to the reader.
export async function fetchAssignmentSolutionImages(aqId) {
  if (!supabase) return { data: [], error: null };
  try {
    const r = await supabase.from('assignment_question_solution_images').select('path, alt_text, width, height, position')
      .eq('assignment_question_id', aqId).order('position', { ascending: true });
    return { data: r.error ? [] : (r.data ?? []), error: null };
  } catch { return { data: [], error: null }; }
}

// Signed URLs, cached until shortly before they expire.
const TTL = 3600;
const cache = new Map();
export async function signImageUrls(paths) {
  const now = Date.now();
  const need = paths.filter((p) => !(cache.get(p)?.exp > now));
  if (need.length) {
    if (isDemoActive()) {
      const m = await import('../../demo/demoFetch');
      need.forEach((p) => cache.set(p, { url: m.demoImageUrl(p), exp: now + TTL * 900 }));
    } else {
      const { data, error } = await supabase.storage.from(IMAGES_BUCKET).createSignedUrls(need, TTL);
      if (error) return { data: null, error };
      (data ?? []).forEach((d) => { if (d.signedUrl) cache.set(d.path, { url: d.signedUrl, exp: now + TTL * 900 }); });
    }
  }
  return { data: Object.fromEntries(paths.map((p) => [p, cache.get(p)?.url ?? null])), error: null };
}

// Upload one prepared file and register it. On a refused registration the uploaded file is removed again.
// partId: the image belongs to that part of the question (M8); the file still lives under the question's folder.
// kind: 'body' (the question's or part's own images) or 'solution' (images inside the solution, M19).
export async function addQuestionImage(ownerId, questionId, { blob, type, width, height, alt, position = null }, partId = null, kind = 'body') {
  const path = `${ownerId}/${questionId}/${newId()}.${EXT[type]}`;
  const up = await supabase.storage.from(IMAGES_BUCKET).upload(path, blob, { contentType: type, upsert: false });
  if (up.error) return { data: null, error: up.error };
  const common = { p_path: path, p_alt: alt ?? '', p_width: width ?? null, p_height: height ?? null, p_position: position };
  const { data, error } = kind === 'solution'
    ? await supabase.rpc('add_solution_image', { p_question_id: questionId, p_part_id: partId ?? null, ...common })
    : partId
      ? await supabase.rpc('add_part_image', { p_part_id: partId, ...common })
      : await supabase.rpc('add_question_image', { p_question_id: questionId, ...common });
  if (error || !data?.ok) {
    await supabase.storage.from(IMAGES_BUCKET).remove([path]);
    return { data: null, error: error ?? { message: data?.reason ?? 'refused', reason: data?.reason } };
  }
  return { data: { ...data, path }, error: null };
}

const rpcName = (verb, part, kind) => (kind === 'solution' ? `${verb}_solution_image` : `${verb}_${part ? 'part' : 'question'}_image`);

export function updateQuestionImageAlt(id, alt, part = false, kind = 'body') {
  return supabase.rpc(rpcName('update', part, kind), { p_id: id, p_alt: alt ?? '' });
}

// Removes the image from the question. The file itself is deleted only when no published assignment still shows it.
export async function removeQuestionImage(id, part = false, kind = 'body') {
  const { data, error } = await supabase.rpc(rpcName('remove', part, kind), { p_id: id });
  if (error) return { data: null, error };
  if (data?.deletable && data.path) await supabase.storage.from(IMAGES_BUCKET).remove([data.path]); // best effort
  return { data, error: null };
}

// Applies the editor's image list after the question itself was saved.
// items: the list as shown (kept server images and new ones, in order) plus removed server images ({ removed: true }).
// Order is kept: removals first (the server closes the gaps), then each new image is inserted at its place.
// → { failed: number }
// partId: the list is one part's images (M8). kind 'solution': the list is the images inside that solution (M19).
export async function applyImageChanges(questionId, items, savedAlt = {}, partId = null, kind = 'body') {
  let failed = 0;
  const { data: auth } = await supabase.auth.getUser();
  const ownerId = auth?.user?.id;
  if (!ownerId) return { failed: items.filter((i) => i.removed || !i.id).length || 1 };
  for (const x of items.filter((i) => i.id && i.removed)) {
    const { error } = await removeQuestionImage(x.id, Boolean(partId), kind); if (error) failed += 1;
  }
  const shown = items.filter((i) => !i.removed);
  for (let i = 0; i < shown.length; i += 1) {
    const x = shown[i];
    if (x.id) {
      if ((x.alt_text ?? '') !== (savedAlt[x.id] ?? '')) { const { error } = await updateQuestionImageAlt(x.id, x.alt_text, Boolean(partId), kind); if (error) failed += 1; }
    } else if (x.blob) {
      const { error } = await addQuestionImage(ownerId, questionId, { blob: x.blob, type: x.type, width: x.width, height: x.height, alt: x.alt_text, position: i }, partId, kind);
      if (error) failed += 1;
    }
  }
  return { failed };
}

// Files of images that went away with a removed part (save_question_parts → removed_images). Only files that no
// published assignment and no other question still shows are deleted; a failure here only leaves an unused file.
export async function removeUnusedImageFiles(removed) {
  const paths = (removed ?? []).filter((x) => x?.deletable && x.path).map((x) => x.path);
  if (paths.length) await supabase.storage.from(IMAGES_BUCKET).remove(paths);
}

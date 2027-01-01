import { supabase } from '../../lib/supabaseClient';
import { isDemoActive } from '../../demo/demoMode';

// Live lesson (M28). Every read and write is a SECURITY DEFINER function: the class's teacher manages, the class's
// students read only what is broadcast (never a draft lesson, never a starting point, never what was typed while paused).
export const fetchLiveState = (lessonId) => supabase.rpc('live_state', { p_lesson_id: lessonId });
export const fetchLiveList = (classId) => supabase.rpc('live_list', { p_class_id: classId });
// kind 'board' (M29) is sent only for a board, so code lessons keep working on a database without M29
export const createLive = ({ classId, title, language, code, status = 'live', from = null, itemTitle = null, kind = 'code' }) =>
  supabase.rpc('live_create', { p_class_id: classId, p_title: title ?? '', p_language: language, p_code: code ?? '', p_status: status, p_from: from,
    p_item_title: itemTitle, ...(kind === 'board' ? { p_kind: 'board' } : {}) });
export const setLiveStatus = (lessonId, status) => supabase.rpc('live_set_status', { p_lesson_id: lessonId, p_status: status });
export const setLiveTitle = (lessonId, title) => supabase.rpc('live_set_title', { p_lesson_id: lessonId, p_title: title });
export const addLiveItem = (lessonId, { title, language, code, kind = 'code' }) =>
  supabase.rpc('live_add_item', { p_lesson_id: lessonId, p_title: title ?? '', p_language: language, p_code: code ?? '', ...(kind === 'board' ? { p_kind: 'board' } : {}) });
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

// ---- a student writes the code from their own screen (M32): one student at a time ----
// the student raises or lowers their own hand; the teacher lowers a student's hand (up false + student)
export const handLive = (lessonId, up, student = null) => supabase.rpc('live_hand', { p_lesson_id: lessonId, p_up: up, p_student: student });
// the teacher gives the writing to one student of the class, or takes it back (null)
export const controlLive = (lessonId, student) => supabase.rpc('live_control', { p_lesson_id: lessonId, p_student: student });
// the student who writes gives it back
export const releaseLive = (lessonId) => supabase.rpc('live_release', { p_lesson_id: lessonId });

// ---- the whiteboard (M29) ----
export const fetchBoard = (itemId) => supabase.rpc('live_board', { p_item_id: itemId });
export const pushBoard = (itemId, ops) => supabase.rpc('live_board_push', { p_item_id: itemId, p_ops: ops });
export const setLiveSide = (lessonId, questionId) => supabase.rpc('live_set_side', { p_lesson_id: lessonId, p_question_id: questionId });

// Images on the board: private bucket 'live-board', '<class>/<lesson>/<uuid>.<ext>'. The teacher's device makes them
// small first (makeBoardImage). Students get short-lived signed links.
export const BOARD_BUCKET = 'live-board';
const uuid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (Math.random() * 16 >> (c / 4))).toString(16)));
export async function uploadBoardImage(classId, lessonId, blob) {
  const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/jpeg' ? 'jpg' : 'webp';
  const path = `${classId}/${lessonId}/${uuid()}.${ext}`;
  if (isDemoActive()) {
    demoImages.set(path, URL.createObjectURL(blob));
    return { data: { path }, error: null };
  }
  const file = new File([blob], `${uuid()}.${ext}`, { type: blob.type });
  const { error } = await supabase.storage.from(BOARD_BUCKET).upload(path, file, { contentType: blob.type, upsert: false });
  return error ? { data: null, error } : { data: { path }, error: null };
}
const demoImages = new Map();
const signed = new Map(); // path -> { url, exp }
export async function signBoardImages(paths, bucket = BOARD_BUCKET) {
  const now = Date.now();
  const need = paths.filter((p) => !(signed.get(`${bucket}:${p}`)?.exp > now));
  if (need.length) {
    if (isDemoActive()) {
      need.forEach((p) => signed.set(`${bucket}:${p}`, { url: demoImages.get(p) ?? demoBoardImage(p), exp: now + 3_000_000 }));
    } else {
      const { data, error } = await supabase.storage.from(bucket).createSignedUrls(need, 3600);
      if (error) return { data: null, error };
      (data ?? []).forEach((d) => { if (d.signedUrl) signed.set(`${bucket}:${d.path}`, { url: d.signedUrl, exp: now + 3_300_000 }); });
    }
  }
  return { data: Object.fromEntries(paths.map((p) => [p, signed.get(`${bucket}:${p}`)?.url ?? null])), error: null };
}
// demo: a soft drawn picture instead of a stored file
function demoBoardImage(path) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='480' height='300'><rect width='480' height='300' rx='18' fill='#eef4ff'/><circle cx='120' cy='120' r='60' fill='#c7d2fe'/><path d='M40 260 L180 150 L270 220 L340 170 L440 260 Z' fill='#a5b4fc'/><text x='240' y='290' font-size='16' text-anchor='middle' fill='#64748b'>${path.endsWith('q.png') ? 'שרטוט השאלה' : 'תמונה'}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// A picked or pasted image, at most 1600 px on its longer side, as WebP (or JPEG where WebP is not made) at ~0.85.
export async function makeBoardImage(file, max = 1600) {
  const bmp = await loadBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)); const h = Math.max(1, Math.round(bmp.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); // transparent parts on white, like the board
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = await new Promise((r) => { canvas.toBlob(r, 'image/webp', 0.85); });
  const out = blob && blob.type === 'image/webp' ? blob : await new Promise((r) => { canvas.toBlob(r, 'image/jpeg', 0.85); });
  if (!out) throw new Error('image');
  return { blob: out, w, h };
}
async function loadBitmap(file) {
  if (typeof createImageBitmap === 'function') { try { return await createImageBitmap(file); } catch { /* fall back */ } }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

// Every question of the course except archived ones (for the question beside the board).
export async function fetchCourseQuestions(courseId) {
  return supabase.from('questions').select('id, title, body_md, programming_language, question_type, updated_at')
    .eq('course_id', courseId).neq('status', 'archived').order('updated_at', { ascending: false }).limit(400);
}

// One question as the panel beside the board shows it (title, wording, parts, pictures; never a solution, hint or note),
// for the teacher's preview before choosing it. The teacher reads only their own questions (RLS).
export async function fetchQuestionPreview(questionId) {
  const img = (im) => ({ path: im.path, w: im.width, h: im.height, alt: im.alt_text, position: im.position ?? 0 });
  const byPos = (a, b) => (a.position ?? 0) - (b.position ?? 0);
  const [{ data: q, error }, { data: parts }, { data: imgs }, { data: partImgs }] = await Promise.all([
    supabase.from('questions').select('id, title, body_md, question_type').eq('id', questionId).maybeSingle(),
    supabase.from('question_parts').select('id, label, body_md, position').eq('question_id', questionId),
    supabase.from('question_images').select('path, width, height, alt_text, position').eq('question_id', questionId),
    supabase.from('question_part_images').select('part_id, path, width, height, alt_text, position').eq('question_id', questionId),
  ]);
  if (error || !q) return { data: null, error: error ?? new Error('not_found') };
  const images = (imgs ?? []).map(img).sort(byPos);
  const ps = [...(parts ?? [])].sort(byPos).map((p) => ({
    label: p.label ?? '', body: p.body_md ?? '', images: (partImgs ?? []).filter((x) => x.part_id === p.id).map(img).sort(byPos),
  }));
  return { data: { q: q.id, title: q.title ?? '', body: q.body_md ?? '', type: q.question_type ?? null, images, parts: ps, paths: [...images, ...ps.flatMap((p) => p.images)].map((x) => x.path) }, error: null };
}

// The assignments of a class (newest first), to pick a question from the practice the teacher is working on now
export async function fetchClassAssignments(classId) {
  const { data, error } = await supabase.from('assignment_classes').select('assignment:assignments(id, title, status, created_at)').eq('class_id', classId);
  if (error) return { data: null, error };
  const list = (data ?? []).map((r) => r.assignment).filter(Boolean).filter((a, i, all) => all.findIndex((x) => x.id === a.id) === i);
  return { data: list.sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))), error: null };
}

// The questions of one assignment, in its order (a question with parts once), as the bank has them now: the panel beside
// the board shows the bank's question (live_set_side), so the list shows the same words.
export async function fetchAssignmentQuestionList(assignmentId) {
  const sel = (extra) => supabase.from('assignment_questions').select(`id, question_id, position, title, body_md${extra}`)
    .eq('assignment_id', assignmentId).order('position', { ascending: true });
  let r = await sel(', parent_id');
  if (r.error && /parent_id/i.test(r.error.message ?? '')) r = await sel('');
  if (r.error) return { data: null, error: r.error };
  const rows = (r.data ?? []).filter((x) => !x.parent_id && x.question_id);
  const ids = [...new Set(rows.map((x) => x.question_id))];
  const { data: bank } = ids.length ? await supabase.from('questions').select('id, title, body_md').in('id', ids) : { data: [] };
  const byId = new Map((bank ?? []).map((q) => [q.id, q]));
  return {
    data: rows.filter((x) => byId.has(x.question_id)).map((x) => {
      const q = byId.get(x.question_id);
      return { id: q.id, title: q.title ?? x.title ?? '', body_md: q.body_md ?? x.body_md ?? '' };
    }).filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i),
    error: null,
  };
}

// Starter code from the question bank: ONLY starter_code (never a solution, explanation or hint), from the variant in
// the lesson's language when there is one. Teachers read their own questions (RLS: owner).
export async function fetchQuestionStarter(questionId, language) {
  const [{ data: q, error }, { data: vars }] = await Promise.all([
    supabase.from('questions').select('title, programming_language, starter_code').eq('id', questionId).maybeSingle(),
    supabase.from('question_variants').select('programming_language, starter_code').eq('question_id', questionId),
  ]);
  if (error || !q) return { data: null, error: error ?? new Error('not_found') };
  const variant = (vars ?? []).find((v) => v.programming_language === language);
  return { data: { title: q.title, code: variant?.starter_code ?? q.starter_code ?? '', language: variant ? language : (q.programming_language || language) }, error: null };
}

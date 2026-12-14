import { supabase } from '../../lib/supabaseClient';
import { isDemoActive } from '../../demo/demoMode';

// Class files (C2). The bucket is private: the browser only gets a short-lived signed link when a file is opened.
// Only the class teacher uploads; the server re-checks owner, path, type and size on registration.
export const FILES_BUCKET = 'class-files';
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_FILES = 50;

export const FILE_TYPES = {
  'application/pdf': 'pdf',
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-powerpoint': 'ppt', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};
// Some systems send an empty or generic type: fall back to the file name's extension.
const BY_EXT = Object.fromEntries(Object.entries(FILE_TYPES).map(([m, e]) => [e, m]));
BY_EXT.jpeg = 'image/jpeg';
export const ACCEPT = [...Object.keys(FILE_TYPES), ...Object.keys(BY_EXT).map((e) => `.${e}`)].join(',');

// → { type, ext, title } or { reason: 'bad_type' | 'too_big' | 'empty' }
export function checkFile(file) {
  const name = String(file?.name ?? '');
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
  const type = FILE_TYPES[file?.type] ? file.type : BY_EXT[ext];
  if (!type) return { reason: 'bad_type' };
  if (!file.size) return { reason: 'empty' };
  if (file.size > MAX_FILE_BYTES) return { reason: 'too_big' };
  const title = name.replace(/\.[a-z0-9]+$/i, '').trim().slice(0, 200) || name.slice(0, 200);
  return { type, ext: FILE_TYPES[type], title };
}

export const kindOf = (mime) => (String(mime).startsWith('image/') ? 'image'
  : /pdf/.test(mime) ? 'pdf' : /sheet|excel/.test(mime) ? 'sheet' : /presentation|powerpoint/.test(mime) ? 'slides' : 'doc');

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (Math.random() * 16 >> (c / 4))).toString(16)));

export const listClassFiles = (classId) => supabase.rpc('list_class_files', { p_class_id: classId });
export const renameClassFile = (id, title) => supabase.rpc('rename_class_file', { p_id: id, p_title: title });

// Upload, then register. If the server refuses the registration, the uploaded object is removed again.
export async function uploadClassFile(classId, file, title) {
  const c = checkFile(file);
  if (c.reason) return { data: { ok: false, reason: c.reason }, error: null };
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid) return { data: null, error: { message: 'no user' } };
  const path = `${classId}/${uid}/${newId()}.${c.ext}`;
  const up = await supabase.storage.from(FILES_BUCKET).upload(path, file, { contentType: c.type, upsert: false });
  if (up.error) return { data: null, error: up.error };
  const { data, error } = await supabase.rpc('add_class_file', { p_class_id: classId, p_path: path, p_title: title ?? c.title });
  if (error || !data?.ok) {
    await supabase.storage.from(FILES_BUCKET).remove([path]); // best effort
    return { data: data ?? null, error: error ?? null };
  }
  return { data, error: null };
}

// Removes the row (the server answers with the path), then the object itself.
export async function removeClassFile(id) {
  const { data, error } = await supabase.rpc('remove_class_file', { p_id: id });
  if (error) return { data: null, error };
  if (data?.path) await supabase.storage.from(FILES_BUCKET).remove([data.path]); // best effort
  return { data, error: null };
}

// A link that works for five minutes; opening the file is a new link each time.
export async function signedFileUrl(path) {
  if (isDemoActive()) {
    const m = await import('../../demo/demoFetch');
    return { data: m.demoFileUrl(path), error: null };
  }
  const { data, error } = await supabase.storage.from(FILES_BUCKET).createSignedUrl(path, 300);
  return { data: data?.signedUrl ?? null, error };
}

// Opens in a new tab. The tab is opened right away (inside the click), so pop-up blockers let it through,
// and is pointed at the signed link once it arrives.
export async function openClassFile(path) {
  const w = typeof window !== 'undefined' ? window.open('', '_blank') : null;
  const { data: url, error } = await signedFileUrl(path);
  if (error || !url) { w?.close(); return { error: error ?? { message: 'no url' } }; }
  if (w) { w.opener = null; w.location.href = url; } else window.location.assign(url);
  return { error: null };
}

export const formatSize = (n) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
  : `${Math.max(1, Math.round(n / 1024))} KB`);

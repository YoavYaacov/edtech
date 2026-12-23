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
// `sniffed` is a type read from the file's own first bytes (see sniffType), used only when the
// browser gives neither a known type nor a known extension.
export function checkFile(file, sniffed) {
  const name = String(file?.name ?? '');
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
  // A type can arrive as "application/PDF" or with parameters ("application/pdf; name=…"): compare its core only.
  const given = String(file?.type ?? '').split(';')[0].trim().toLowerCase();
  const type = FILE_TYPES[given] ? given : BY_EXT[ext] ?? (FILE_TYPES[sniffed] ? sniffed : undefined);
  if (!type) return { reason: 'bad_type' };
  if (!file.size) return { reason: 'empty' };
  if (file.size > MAX_FILE_BYTES) return { reason: 'too_big' };
  const title = name.replace(/\.[a-z0-9]+$/i, '').trim().slice(0, 200) || name.slice(0, 200);
  return { type, ext: FILE_TYPES[type], title };
}

// Reads the file's type from its first bytes. Android's picker (e.g. from Google Drive) can hand over a
// file with no extension in its name and an empty or generic type ("application/octet-stream").
// Only the allowed kinds are recognised; anything else stays refused. Old Office files (.doc/.xls/.ppt)
// share one signature that does not tell them apart, so they are not guessed.
const HEAD_BYTES = 64 * 1024;
const FILES_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const FILES_PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const FILES_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const startsWith = (b, sig, at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
function findAscii(b, s, limit = b.length) {
  const sig = ascii(s); const end = Math.min(limit, b.length) - sig.length;
  for (let i = 0; i <= end; i += 1) if (startsWith(b, sig, i)) return true;
  return false;
}
export function sniffBytes(b) {
  if (!b?.length) return null;
  if (findAscii(b, '%PDF-', 1024)) return 'application/pdf';
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8)) return 'image/webp';
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]) && findAscii(b, '[Content_Types].xml')) {
    if (findAscii(b, 'word/')) return FILES_DOCX;
    if (findAscii(b, 'ppt/')) return FILES_PPTX;
    if (findAscii(b, 'xl/')) return FILES_XLSX;
  }
  return null;
}

async function readHead(file) {
  const part = file.slice(0, HEAD_BYTES);
  if (typeof part.arrayBuffer === 'function') return new Uint8Array(await part.arrayBuffer());
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result));
    r.onerror = () => resolve(null);
    r.readAsArrayBuffer(part);
  });
}
export async function sniffType(file) {
  try { return sniffBytes(await readHead(file)); } catch { return null; }
}

// Like checkFile, but when the type and the name say nothing usable, looks at the file's first bytes.
export async function detectFile(file) {
  const c = checkFile(file);
  if (c.reason !== 'bad_type' || !file?.slice) return c;
  return checkFile(file, await sniffType(file));
}

export const kindOf = (mime) => (String(mime).startsWith('image/') ? 'image'
  : /pdf/.test(mime) ? 'pdf' : /sheet|excel/.test(mime) ? 'sheet' : /presentation|powerpoint/.test(mime) ? 'slides' : 'doc');

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (Math.random() * 16 >> (c / 4))).toString(16)));

export const listClassFiles = (classId) => supabase.rpc('list_class_files', { p_class_id: classId });
export const renameClassFile = (id, title) => supabase.rpc('rename_class_file', { p_id: id, p_title: title });

// Upload, then register. If the server refuses the registration, the uploaded object is removed again.
export async function uploadClassFile(classId, file, title) {
  const c = await detectFile(file);
  if (c.reason) return { data: { ok: false, reason: c.reason }, error: null };
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid) return { data: null, error: { message: 'no user' } };
  const path = `${classId}/${uid}/${newId()}.${c.ext}`;
  // supabase-js sends a File as form data, where Storage records the file's own type as is and ignores
  // contentType. Unless that type is exactly the one found above (empty, generic, other casing, with
  // parameters), the file is re-wrapped with it; otherwise the server refuses the registration.
  const body = file.type === c.type ? file : new File([file], `${newId()}.${c.ext}`, { type: c.type });
  const up = await supabase.storage.from(FILES_BUCKET).upload(path, body, { contentType: c.type, upsert: false });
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

// Reads the files the teacher dropped: JSON files, or ZIP files that hold one JSON file and its images (paths in the JSON
// are relative to the JSON file's folder; __MACOSX and folders are ignored), like the helpers' checker does.
import JSZip from 'jszip';

export const MAX_FILE_BYTES = 30 * 1024 * 1024;
const IMG = /\.(png|jpe?g|webp)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
export const mimeOf = (name) => MIME[String(name).split('.').pop().toLowerCase()] ?? null;

async function sha256Hex(bytes) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parseJson(bytes) {
  const text = new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
  return JSON.parse(text);
}

const readBytes = (file) => (file.arrayBuffer ? file.arrayBuffer() : new Response(file).arrayBuffer());

// → { name, sha256, data, images: { rel: { size, blob, type } }, error }
//   sha256 is of the JSON file's own bytes, so the same file sent alone or inside a ZIP counts as the same file.
export async function loadFile(file) {
  const base = { name: file.name, sha256: null, data: null, images: {}, error: null };
  try {
    if (file.size > MAX_FILE_BYTES) return { ...base, error: 'הקובץ גדול מ־30MB' };
    const bytes = new Uint8Array(await readBytes(file));
    if (/\.zip$/i.test(file.name)) {
      let zip;
      try { zip = await JSZip.loadAsync(bytes); } catch { return { ...base, error: 'קובץ ZIP פגום או לא נקרא' }; }
      const names = Object.values(zip.files).filter((f) => !f.dir && !f.name.includes('__MACOSX')).map((f) => f.name);
      const js = names.filter((n) => /\.json$/i.test(n));
      if (js.length !== 1) return { ...base, error: 'ב־ZIP צריך להיות קובץ JSON אחד בדיוק' };
      const root = js[0].includes('/') ? js[0].slice(0, js[0].lastIndexOf('/')) : '';
      const jsonBytes = await zip.file(js[0]).async('uint8array');
      let data;
      try { data = parseJson(jsonBytes); } catch (e) { return { ...base, error: `ה־JSON שבתוך ה־ZIP לא תקין: ${e.message}` }; }
      const images = {};
      for (const n of names.filter((x) => IMG.test(x))) {
        const rel = root && n.startsWith(`${root}/`) ? n.slice(root.length + 1) : n;
        const type = mimeOf(n);
        const blob = new Blob([await zip.file(n).async('uint8array')], { type });
        images[rel] = { size: blob.size, blob, type };
      }
      return { ...base, sha256: await sha256Hex(jsonBytes), data, images };
    }
    if (!/\.json$/i.test(file.name)) return { ...base, error: 'אפשר להעלות רק קובצי JSON או ZIP' };
    let data;
    try { data = parseJson(bytes); } catch (e) { return { ...base, error: `ה־JSON לא תקין: ${e.message}` }; }
    return { ...base, sha256: await sha256Hex(bytes), data };
  } catch (e) {
    return { ...base, error: `הקובץ לא נקרא: ${e?.message ?? e}` };
  }
}

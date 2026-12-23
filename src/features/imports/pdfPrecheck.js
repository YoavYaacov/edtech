// R1B-1 — checks done in the browser BEFORE anything is uploaded or sent to an AI service.
// The server (finalize_import_upload) enforces the same limits and stays the authority; these only save the teacher a
// pointless upload. The numbers mirror private.import_settings (max_file_bytes, max_pages, scanned_*).
// Nothing here is specific to any particular PDF.

export const LIMITS = { maxBytes: 20 * 1024 * 1024, maxPages: 30, maxCandidates: 60, scannedMinChars: 80, scannedMinTextPct: 30 };

// Returns null when fine, otherwise a reason code.
// A PDF picked from Google Drive on Android can come with no ".pdf" in its name and an empty, generic or
// oddly written type. Such a file passes here and is accepted only if its first bytes are a PDF (isPdfBytes).
const GENERIC_TYPES = new Set(['', 'application/octet-stream', 'binary/octet-stream', 'application/x-pdf', 'application/acrobat']);
export function checkFile(file, limits = LIMITS) {
  if (!file) return 'no_file';
  const name = String(file.name ?? '');
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
  const type = String(file.type ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/pdf' && ext !== 'pdf' && !GENERIC_TYPES.has(type)) return 'not_pdf';
  if (!(file.size > 0)) return 'empty_file';
  if (file.size > limits.maxBytes) return 'file_too_large';
  return null;
}

// True when the bytes are a PDF ("%PDF-" within the first 1024 bytes, as PDF readers allow).
export function isPdfBytes(buffer) {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer ?? new ArrayBuffer(0));
  const sig = [0x25, 0x50, 0x44, 0x46, 0x2d];
  const end = Math.min(1024, b.length) - sig.length;
  for (let i = 0; i <= end; i += 1) if (sig.every((v, j) => b[i + j] === v)) return true;
  return false;
}

// pageStats: [{ chars, images }]. Mirrors the server: a PDF with too few text pages is treated as scanned.
export function checkPdfStats(pageCount, pageStats, limits = LIMITS) {
  if (!Number.isInteger(pageCount) || pageCount < 1) return 'unreadable';
  if (pageCount > limits.maxPages) return 'too_many_pages';
  if (Array.isArray(pageStats) && pageStats.length > 0) {
    const textPages = pageStats.filter((s) => (s?.chars ?? 0) >= limits.scannedMinChars).length;
    if (textPages * 100 < pageStats.length * limits.scannedMinTextPct) return 'scanned_pdf';
  }
  return null;
}

export async function sha256Hex(buffer, subtle = globalThis.crypto?.subtle) {
  const digest = await subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}



// Returns { pageCount, pageStats: [{ chars, images }] } or throws (an unreadable / encrypted PDF).
export async function analyzePdf(buffer) {
  const { loadPdfjs } = await import('./pdfLoader');
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer.slice(0)), isEvalSupported: false });
  const doc = await task.promise;
  try {
    const pageStats = [];
    const imageOps = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject]);
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      let chars = 0; let images = 0;
      try {
        const text = await page.getTextContent();
        chars = text.items.reduce((s, it) => s + (typeof it.str === 'string' ? it.str.length : 0), 0);
      } catch { /* a page without readable text counts as 0 characters */ }
      try {
        const ops = await page.getOperatorList();
        images = ops.fnArray.filter((f) => imageOps.has(f)).length;
      } catch { /* image count is informational only */ }
      pageStats.push({ chars, images });
      page.cleanup();
    }
    return { pageCount: doc.numPages, pageStats };
  } finally {
    await doc.destroy();
  }
}

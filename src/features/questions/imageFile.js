// Checks and prepares an image picked by the teacher before it is uploaded.
// Allowed: PNG, JPEG, WebP up to 5MB (the bucket enforces the same). Large photos are scaled down in the browser when
// the browser can do it; if it cannot, an over-size file is refused with a clear message.
export const ACCEPT = 'image/png,image/jpeg,image/webp';
export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_SIDE = 2400;
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function checkImageType(file) {
  if (!file || !TYPES.has(file.type)) return 'type';
  return null;
}

function readSize(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || null, height: img.naturalHeight || null, img });
    img.onerror = () => resolve({ width: null, height: null, img: null });
    img.src = url;
  });
}

function scale(img, width, height, type) {
  const k = Math.min(1, MAX_SIDE / Math.max(width, height));
  const w = Math.round(width * k); const h = Math.round(height * k);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return Promise.resolve(null);
  canvas.width = w; canvas.height = h;
  ctx.drawImage(img, 0, 0, w, h);
  const out = type === 'image/png' ? 'image/png' : 'image/jpeg';
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ? { blob: b, type: out, width: w, height: h } : null), out, 0.88));
}

// → { ok: true, blob, type, width, height, url } | { ok: false, reason: 'type' | 'size' }
export async function prepareImage(file) {
  const bad = checkImageType(file);
  if (bad) return { ok: false, reason: bad };
  const url = URL.createObjectURL(file);
  const { width, height, img } = await readSize(url);
  let res = { blob: file, type: file.type, width, height };
  if (img && width && height && (file.size > MAX_BYTES || Math.max(width, height) > MAX_SIDE)) {
    try { res = (await scale(img, width, height, file.type)) ?? res; } catch { /* keep the original */ }
  }
  if (res.blob.size > MAX_BYTES) { URL.revokeObjectURL(url); return { ok: false, reason: 'size' }; }
  const finalUrl = res.blob === file ? url : (URL.revokeObjectURL(url), URL.createObjectURL(res.blob));
  return { ok: true, ...res, url: finalUrl };
}

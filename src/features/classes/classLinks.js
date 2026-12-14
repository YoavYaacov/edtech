// Pure helpers for the class links card (C1). The database accepts only https:// addresses with a host.

const HTTPS = /^https:\/\/[^\s/?#]+\S*$/;

// What the teacher typed → the address to save, or a reason it can't be saved.
// "www.example.com/x" becomes "https://www.example.com/x"; "http://" is refused (the server refuses it too).
export function normalizeUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { reason: 'bad_url' };
  if (/^http:\/\//i.test(s)) return { reason: 'not_https' };
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s.replace(/^https:/i, 'https:') : `https://${s}`;
  if (!HTTPS.test(withScheme) || withScheme.length > 2000) return { reason: 'bad_url' };
  return { url: withScheme };
}

// "https://www.example.com/a/b" → "example.com" (shown quietly next to the title)
export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// Moves one id up (-1) or down (+1) in the list; returns the new id order, or null if it can't move.
export function moveId(ids, id, dir) {
  const i = ids.indexOf(id); const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  const out = [...ids]; [out[i], out[j]] = [out[j], out[i]];
  return out;
}

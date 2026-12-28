// Where a paste came from (M18, AI-use signals). Everything here stays in the student's browser:
//   * every copy/cut inside הבנתי (a lesson, the board, the question, the student's own answer) leaves a FINGERPRINT
//     (a short hash of the text without spaces) in localStorage, never the text itself;
//   * a paste is compared with the question text / starter code, with the text already in the answer, and with those
//     fingerprints. What matches none of them came from outside the app (another site, an AI chat, a file, WhatsApp).
// Only the resulting kind and length are reported to the server.

const KEY = 'hv.copyPrints.v1';
const MAX_PRINTS = 150;
const MAX_AGE_MS = 7 * 864e5;
const MIN_LEN = 6; // shorter copies are words, not code

export const squash = (s) => String(s ?? '').replace(/\s+/g, '');

// cyrb53: fast 53-bit string hash (not cryptographic; it only has to tell copies apart)
export function hash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

// A whole copy and each of its lines are kept, so pasting one line of a copied block still counts as "inside the app".
export function recordCopy(text, source = 'app', now = Date.now()) {
  const whole = squash(text);
  if (whole.length < MIN_LEN) return;
  const lines = String(text).split('\n').map(squash).filter((l) => l.length >= MIN_LEN);
  const hs = [...new Set([hash(whole), ...lines.slice(0, 80).map(hash)])];
  try {
    const kept = read().filter((p) => now - p.t < MAX_AGE_MS && !hs.includes(p.h));
    const next = [...kept, ...hs.map((h) => ({ h, s: source, t: now }))].slice(-MAX_PRINTS);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* storage full or blocked: the paste then counts as outside, which the teacher's view treats as a hint only */ }
}

export function copiedInApp(text, now = Date.now()) {
  const prints = read().filter((p) => now - p.t < MAX_AGE_MS);
  if (!prints.length) return false;
  const set = new Set(prints.map((p) => p.h));
  const whole = squash(text);
  if (set.has(hash(whole))) return true;
  // a multi-line paste counts as copied in the app when every substantial line was
  const lines = String(text).split('\n').map(squash).filter((l) => l.length >= MIN_LEN);
  return lines.length > 0 && lines.every((l) => set.has(hash(l)));
}

// 'question' | 'app' | 'outside'
//   questionText  the question's text and starter code as the student sees them
//   before        the answer's text before the paste (moving own lines around is not a paste from outside)
export function classifyPaste(text, { questionText = '', before = '' } = {}) {
  const p = squash(text);
  if (p.length === 0) return 'app';
  if (p.length >= 2 && squash(questionText).includes(p)) return 'question';
  if (p.length >= MIN_LEN && squash(before).includes(p)) return 'app';
  if (copiedInApp(text)) return 'app';
  // a short paste that is not in the question (a keyword, a symbol) is not worth a source
  return 'outside';
}

let installed = false;
// One listener for the whole app: every copy or cut leaves a fingerprint.
export function installCopyListener(win = typeof window !== 'undefined' ? window : null) {
  if (!win || installed) return;
  installed = true;
  const onCopy = (e) => {
    let text = '';
    try { text = e.clipboardData?.getData('text/plain') || ''; } catch { text = ''; }
    if (!text) { try { text = String(win.getSelection?.() ?? ''); } catch { text = ''; } }
    if (text) recordCopy(text, 'app');
  };
  // bubble phase: editors such as CodeMirror fill clipboardData first
  win.addEventListener('copy', onCopy);
  win.addEventListener('cut', onCopy);
}

// Lesson numbers (M27, Yoav 30.12.2026): "1.1", "1.2" ... "1.10", per his plan. Pure helpers, no DOM, no network.
// Format = the database check: 1 to 4 whole numbers (up to 3 digits each) joined by dots. Leading zeros are dropped.
// Sorting goes part by part, so 1.10 comes after 1.9 and 2.1 after 1.11; a lesson with no number comes after numbered ones.

const FORMAT = /^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$/;

// any value → the normalised number, or null
export function parseLessonNumber(v) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!FORMAT.test(s)) return null;
  return s.split('.').map((p) => String(Number(p))).join('.');
}

// A number at the START of a file, folder or title: "1.1 איך מחשב חושב.zip", "3.10_nested.html", "2.4-and-or/".
// Needs at least one dot, so "2026 lessons" or "lesson-5" are not read as numbers.
const PREFIX = /^\s*([0-9]{1,3}(?:\.[0-9]{1,3}){1,3})(?=$|[\s_\-.)\]·:–—])/;
export function numberFromName(name) {
  if (typeof name !== 'string') return null;
  const base = name.replace(/\/+$/, '').split('/').pop();
  const m = base.match(PREFIX);
  return m ? parseLessonNumber(m[1]) : null;
}

// The title without a leading copy of its number ("1.1 איך מחשב חושב?" → "איך מחשב חושב?"); other titles unchanged.
export function stripNumberPrefix(title, number) {
  if (!number || typeof title !== 'string') return title;
  const m = title.match(PREFIX);
  if (!m || parseLessonNumber(m[1]) !== number) return title;
  const rest = title.slice(m[0].length).replace(/^[\s_\-.)\]·:–—]+/, '').trim();
  return rest || title;
}

// The number an upload carries: the manifest first, then the file / folder name, then the title.
export function uploadNumber({ manifest, names = [], title }) {
  const fromManifest = parseLessonNumber(manifest?.lessonNumber);
  if (fromManifest) return { number: fromManifest, from: 'manifest' };
  for (const n of names) { const x = numberFromName(n); if (x) return { number: x, from: 'name' }; }
  const fromTitle = numberFromName(title);
  return fromTitle ? { number: fromTitle, from: 'title' } : { number: null, from: null };
}

// sort: numbered first, part by part; equal or both unnumbered → 0 (the caller breaks the tie)
export function compareLessonNumbers(a, b) {
  const x = parseLessonNumber(a); const y = parseLessonNumber(b);
  if (!x && !y) return 0;
  if (!x) return 1;
  if (!y) return -1;
  const p = x.split('.').map(Number); const q = y.split('.').map(Number);
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    const d = (p[i] ?? -1) - (q[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

// Checks a hevanti-questions v1 file: first against the official schema (schemaCheck.js), then the same content rules
// as the helpers' checker (skills/hevanti-builder/scripts/questions.py): course and topics, Markdown and formulas,
// hints, solutions, images in the ZIP, duplicate refs. No AI and no network: everything is decided here, the same way
// every time. Messages are in Hebrew because the teacher reads them.
import { checkAgainstSchema } from './schemaCheck';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMG_EXT = /\.(png|jpe?g|webp)$/i;

// Same normalisation as questions.py norm(): no niqqud, Hebrew punctuation to ASCII, one space, lower case.
export function norm(s) {
  return String(s ?? '')
    .replace(/[֑-ׇ]/g, '')
    .replace(/״/g, '"').replace(/׳/g, "'").replace(/־/g, '-').replace(/–/g, '-').replace(/·/g, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

export function stripCode(md) {
  return String(md ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
}

const FIELD_HE = {
  title: 'כותרת', body_md: 'גוף', difficulty: 'רמת קושי', question_type: 'סוג שאלה', programming_language: 'שפת תכנות',
  is_language_neutral: 'ניטרלית לשפה', starter_code: 'קוד התחלתי', topic_ids: 'נושאים', topic_paths: 'נתיבי נושאים',
  tags: 'תגיות', hints: 'רמזים', solution: 'פתרון', parts: 'סעיפים', images: 'תמונות', teacher_notes: 'הערות למורה',
  ref: 'ref', final_answer_md: 'תשובה סופית', explanation_md: 'פתרון מלא', solution_code: 'קוד פתרון', content_md: 'תוכן',
  level: 'רמה', label: 'תווית', points: 'ניקוד', file: 'קובץ', alt: 'תיאור', format: 'format', version: 'version',
  course: 'מקצוע', course_id: 'מזהה מקצוע', batch: 'batch', source: 'מקור', questions: 'שאלות', type: 'סוג', name: 'שם', year: 'שנה',
};

// ['questions', 3, 'parts', 0, 'hints', 1, 'content_md'] → { q: 3, where: 'סעיף 1 · רמז 2 · תוכן' }
function placeOf(path) {
  let q = null; const bits = [];
  for (let i = 0; i < path.length; i += 1) {
    const k = path[i]; const next = path[i + 1];
    if (k === 'questions' && typeof next === 'number') { q = next; i += 1; continue; }
    if (k === 'parts' && typeof next === 'number') { bits.push(`סעיף ${next + 1}`); i += 1; continue; }
    if (k === 'hints' && typeof next === 'number') { bits.push(`רמז ${next + 1}`); i += 1; continue; }
    if (k === 'images' && typeof next === 'number') { bits.push(`תמונה ${next + 1}`); i += 1; continue; }
    if (typeof k === 'number') { bits.push(String(k + 1)); continue; }
    bits.push(FIELD_HE[k] ?? k);
  }
  return { q, where: bits.join(' · ') };
}

class Report {
  constructor() { this.issues = []; }
  add(level, q, where, msg) { this.issues.push({ level, q, where, msg }); }
  E(q, where, msg) { this.add('error', q, where, msg); }
  W(q, where, msg) { this.add('warning', q, where, msg); }
}

function checkMd(r, q, where, md, { allowEmpty = true } = {}) {
  if (md == null || typeof md !== 'string') return; // type and length: the schema
  if (!allowEmpty && !md.trim()) r.E(q, where, 'ריק');
  const t = stripCode(md);
  if (/\\\(|\\\)|\\\[|\\\]/.test(t)) r.E(q, where, 'נוסחה בסימון \\( \\) או \\[ \\]. בהבנתי: $...$ בשורה ו־$$...$$ בנפרד');
  if (/<(?!-)[a-zA-Z/][^>]*>/.test(t) && !/\$[^$]*<[^$]*\$/.test(t)) r.W(q, where, 'נראה כמו HTML. האתר לא מציג HTML, רק Markdown');
  const t2 = t.replace(/\\\$/g, '').replace(/\$\$[\s\S]*?\$\$/g, '');
  if ((t2.match(/\$/g) ?? []).length % 2) r.E(q, where, 'מספר אי־זוגי של $: נוסחה לא נסגרה (סימן דולר רגיל כותבים \\$)');
  if (t.includes('\\displaystyle')) r.W(q, where, '\\displaystyle מיותר. לנוסחה גדולה בשורה נפרדת: $$...$$');
}

function checkHints(r, q, where, hints) {
  if (!Array.isArray(hints)) return;
  const levels = [];
  hints.forEach((h, i) => {
    if (!h || typeof h !== 'object' || ![1, 2, 3].includes(h.level)) return; // the schema reports it
    levels.push(h.level);
    checkMd(r, q, `${where}${where ? ' · ' : ''}רמז ${i + 1}`, h.content_md, { allowEmpty: false });
  });
  if (new Set(levels).size !== levels.length) r.E(q, where || 'רמזים', 'שני רמזים באותה רמה');
  const sorted = [...levels].sort();
  if (levels.length && sorted.some((v, i) => v !== i + 1)) r.W(q, where || 'רמזים', `רמות הרמזים ${sorted.join(', ')}: מומלץ להתחיל מ־1 בלי לדלג`);
}

function checkSolution(r, q, where, sol, needFinal, qtype) {
  const w = where || 'פתרון';
  if (sol == null) { if (needFinal) r.W(q, w, 'אין פתרון ואין תשובה סופית'); return; }
  if (typeof sol !== 'object' || Array.isArray(sol)) return;
  checkMd(r, q, `${where ? `${where} · ` : ''}תשובה סופית`, sol.final_answer_md);
  checkMd(r, q, `${where ? `${where} · ` : ''}פתרון מלא`, sol.explanation_md);
  const fa = typeof sol.final_answer_md === 'string' ? sol.final_answer_md : '';
  if (needFinal && !fa.trim()) r.W(q, w, 'חסרה תשובה סופית. התלמיד בודק את עצמו מולה');
  if ([...fa].length > 400) r.W(q, w, 'התשובה הסופית ארוכה. היא אמורה להיות קצרה; הדרך שייכת לפתרון המלא');
  if (qtype !== 'code' && typeof sol.solution_code === 'string' && sol.solution_code.trim()) r.W(q, w, 'קוד פתרון בשאלה שאינה שאלת קוד');
  const imgs = Array.isArray(sol.images) ? sol.images.length : 0;
  if (imgs && !fa.trim() && !(typeof sol.explanation_md === 'string' && sol.explanation_md.trim()) && !(typeof sol.solution_code === 'string' && sol.solution_code.trim())) {
    r.E(q, w, 'בפתרון יש תמונות בלי טקסט. התלמיד רואה את התמונות רק עם הפתרון, לכן צריך גם פתרון מלא');
  }
}

function checkImages(r, q, where, imgs, available) {
  if (!Array.isArray(imgs)) return;
  imgs.forEach((im, i) => {
    const w = `${where ? `${where} · ` : ''}תמונה ${i + 1}`;
    if (!im || typeof im.file !== 'string' || !IMG_EXT.test(im.file)) return; // the schema reports it
    const found = available[im.file];
    if (!found) r.E(q, w, `הקובץ ${im.file} לא נמצא ב־ZIP`);
    else if (found.size > MAX_IMAGE_BYTES) r.E(q, w, 'תמונה מעל 5MB');
  });
}

// courses: [{ id, title, programming_language, topics: [{ id, parent_id, title, is_archived }] }] (the teacher's own)
export function indexCourse(course) {
  const byId = new Map(course.topics.map((t) => [t.id, t]));
  const pathOf = (t) => { const p = []; let x = t; const seen = new Set(); while (x && !seen.has(x.id)) { seen.add(x.id); p.unshift(x.title); x = byId.get(x.parent_id); } return p; };
  const ids = new Map(); const paths = new Map();
  for (const t of course.topics) {
    const p = pathOf(t);
    ids.set(t.id, p);
    if (t.is_archived) continue;
    const key = p.map(norm).join('\u0001');
    paths.set(key, [...(paths.get(key) ?? []), t.id]);
  }
  return { ...course, ids, paths };
}

export function findCourse(data, courses) {
  const cid = typeof data?.course_id === 'string' ? data.course_id : null;
  const byId = cid && courses.find((c) => c.id === cid);
  if (byId) return byId;
  const name = norm(data?.course);
  const hits = courses.filter((c) => norm(c.title) === name);
  return hits.length === 1 ? hits[0] : null;
}

function resolveTopics(r, i, q, course) {
  const ids = [];
  for (const t of Array.isArray(q.topic_ids) ? q.topic_ids : []) {
    if (typeof t !== 'string') continue;
    if (course.ids.has(t)) ids.push(t);
    else r.E(i, 'נושאים', `מזהה נושא ${t} לא קיים במקצוע הזה`);
  }
  for (const p of Array.isArray(q.topic_paths) ? q.topic_paths : []) {
    if (!Array.isArray(p) || !p.length) continue;
    const key = p.map(norm);
    let hit = course.paths.get(key.join('\u0001'));
    if (!hit) { // a path that ends at the right node (suffix match), if unique
      const cand = [];
      for (const [k, vs] of course.paths) {
        const parts = k.split('\u0001');
        if (parts.length >= key.length && parts.slice(-key.length).join('\u0001') === key.join('\u0001')) cand.push(...vs);
      }
      hit = cand.length === 1 ? cand : null;
    }
    if (hit && hit.length === 1) ids.push(hit[0]);
    else r.E(i, 'נושאים', `הנושא ${p.join(' / ')} לא נמצא בעץ (או שיש כמה התאמות). אין להמציא נושאים`);
  }
  if (!ids.length) r.W(i, 'נושאים', 'לא שויך נושא. בלי נושא השאלה לא תופיע בסינון לפי נושא');
  return [...new Set(ids)];
}

// data: the parsed JSON (possibly edited by the teacher); images: { 'img/a.png': { size } } from the ZIP;
// courses: indexCourse() of each of the teacher's courses; courseOverride: a course id the teacher picked by hand.
// → { issues, course, topicIds: [[...] per question] }
export function validateFile(data, images, courses, { courseOverride = null } = {}) {
  const r = new Report();
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    r.E(null, 'קובץ', 'צריך להיות אובייקט JSON'); return { issues: r.issues, course: null, topicIds: [] };
  }
  if (data.format !== 'hevanti-questions' || data.version !== 1) {
    r.E(null, 'קובץ', 'זה לא קובץ שאלות בפורמט hevanti-questions גרסה 1 (חסרים format ו־version)');
    return { issues: r.issues, course: null, topicIds: [] };
  }
  for (const { path, msg } of checkAgainstSchema(data)) {
    const { q, where } = placeOf(path);
    if (q != null && path.length === 2) r.E(q, 'שאלה', msg); else r.E(q, where || 'קובץ', msg);
  }
  const qs = Array.isArray(data.questions) ? data.questions : [];
  const course = courseOverride ? courses.find((c) => c.id === courseOverride) ?? null : findCourse(data, courses);
  if (!course) r.E(null, 'מקצוע', `המקצוע "${data.course ?? ''}" לא נמצא בקורסים שלך. אפשר לבחור קורס ידנית`);

  const refs = new Set(); const bodies = new Map(); const topicIds = [];
  qs.forEach((q, i) => {
    if (!q || typeof q !== 'object' || Array.isArray(q)) { topicIds.push([]); return; }
    const ref = q.ref;
    if (typeof ref === 'string' && refs.has(ref)) r.E(i, 'ref', 'ref כפול בקובץ');
    refs.add(ref);
    const qt = q.question_type ?? 'text';
    const lang = q.programming_language;
    if (q.is_language_neutral === true && lang) r.E(i, 'שפת תכנות', 'שאלה ניטרלית לשפה לא יכולה לקבוע שפת תכנות');
    if (course && !course.programming_language && (qt === 'code' || lang)) r.W(i, 'סוג שאלה', 'שאלת קוד במקצוע שאינו מדעי המחשב');
    if ((qt === 'code' || qt === 'tracing') && !lang && !q.is_language_neutral) r.W(i, 'שפת תכנות', 'שאלת קוד בלי שפת תכנות: המערכת תשתמש בשפת הקורס');
    const parts = Array.isArray(q.parts) ? q.parts : [];
    checkMd(r, i, 'גוף', q.body_md, { allowEmpty: parts.length > 0 });
    if (!parts.length && typeof q.body_md === 'string' && !q.body_md.trim()) r.E(i, 'גוף', 'גוף השאלה ריק');
    checkHints(r, i, '', q.hints);
    checkSolution(r, i, '', q.solution, !parts.length, qt);
    if (q.solution && typeof q.solution === 'object') {
      checkImages(r, i, 'פתרון', q.solution.images, images);
      if (parts.length && Array.isArray(q.solution.images) && q.solution.images.length) r.W(i, 'פתרון · תמונות', 'בשאלה עם סעיפים התלמיד לא רואה את הפתרון הכללי. שרטוט של סעיף שייך לפתרון של הסעיף');
    }
    checkMd(r, i, 'הערות למורה', q.teacher_notes);
    checkImages(r, i, '', q.images, images);
    if (parts.length === 1) r.W(i, 'סעיפים', 'סעיף אחד בלבד: עדיף שאלה בלי סעיפים');
    parts.forEach((p, j) => {
      if (!p || typeof p !== 'object') return;
      const pw = `סעיף ${j + 1}`;
      if (/^\s*(\*\*)?[א-ת][.)]\s/.test(typeof p.body_md === 'string' ? p.body_md : '')) {
        r.W(i, pw, 'הסעיף מתחיל ב"א." וכו׳: המערכת מוסיפה את האות לבד, כדאי למחוק אותה מהטקסט');
      }
      checkMd(r, i, `${pw} · גוף`, p.body_md, { allowEmpty: false });
      checkHints(r, i, pw, p.hints);
      checkSolution(r, i, pw, p.solution, true, qt);
      if (p.solution && typeof p.solution === 'object') checkImages(r, i, `${pw} · פתרון`, p.solution.images, images);
      checkImages(r, i, pw, p.images, images);
    });
    const key = `${norm(stripCode(q.body_md ?? ''))}|${parts.filter((p) => p && typeof p === 'object').map((p) => norm(p.body_md ?? '')).join('|')}`;
    if (bodies.has(key)) r.W(i, 'תוכן', `זהה בתוכן לשאלה ${bodies.get(key)} באותו קובץ`);
    else bodies.set(key, ref ?? String(i + 1));
    topicIds.push(course ? resolveTopics(r, i, q, course) : []);
  });
  return { issues: r.issues, course, topicIds };
}

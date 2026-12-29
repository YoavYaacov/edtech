// Teacher-only estimate of possible AI use for one answer (M18). Pure functions, no AI call, no cost.
// Seven tools, grouped into independent FAMILIES so one kind of evidence can never decide alone:
//   process     1 paste source · 2 typed vs pasted · 3 paste right after coming back to the window
//   time        4 time compared with the class
//   style       5 style compared with the student's other answers and with the class
//   similar     6 similarity to another student's answer
//   growth      7 how the answer grew (snapshots)
// Points: strong = 2, medium = 1. Level: high only when 3+ families agree (and 4+ points); medium when 2+ families
// agree (or the style family alone is very clear); otherwise low. A paste alone therefore never goes above low. Never proof: a hint for the teacher.

export const STRONG = 2;
export const MEDIUM = 1;

const lines = (s) => String(s ?? '').replace(/\r/g, '').split('\n');
const squash = (s) => String(s ?? '').replace(/\s+/g, '');
const median = (xs) => {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

// Placeholder comments that starter code had before 29.12.2026 (now "// your code here"). Answers started
// before the change still carry them; they are given text, not the student's.
const LEGACY_STARTER_LINES = ['// השלם כאן', '// כתבו את הפתרון כאן', '// כתוב כאן את הפתרון', '// כאן עליך לכתוב את הקוד'].map(squash);

// The part of the answer the student wrote: lines of the starter code are not theirs.
export function ownText(content, starter) {
  const given = new Set([...lines(starter).map(squash).filter(Boolean), ...LEGACY_STARTER_LINES]);
  return lines(content).filter((l) => !given.has(squash(l))).join('\n');
}
export const ownLen = (content, starter) => squash(ownText(content, starter)).length;

// ---------------- 5 style features ----------------
const ADVANCED = [
  ['try / catch', /\btry\s*\{[\s\S]*\bcatch\b/],
  ['printf / String.format', /\b(printf|String\.format)\s*\(/],
  ['אופרטור ? :', /\?[^?:\n;]+:[^:\n;]+;/],
  ['final', /\bfinal\s+\w/],
  ['close()', /\.close\s*\(\s*\)/],
  ['switch', /\bswitch\s*\(/],
  ['Math.', /\bMath\.\w+/],
  ['hasNextInt', /\bhasNext(Int|Double|Line)?\s*\(/],
  ['lambda ->', /->/],
  ['StringBuilder', /\bStringBuilder\b/],
  ['String.valueOf', /\bString\.valueOf\b/],
  ['Integer.parseInt', /\bInteger\.parseInt\b/],
  ['LINQ', /\.(Sum|Max|Min|Average|Where|Select|OrderBy|Any|All)\s*\(/],
  ['בדיקת null', /[=!]=\s*null\b/],
];
const SCANNER_USE = /\b([A-Za-z_]\w*)\s*\.\s*next(?:Int|Line|Double|Long|Boolean)?\s*\(/g;

export function codeFeatures(code) {
  const src = String(code ?? '');
  const ls = lines(src);
  const scanners = [...src.matchAll(SCANNER_USE)].map((m) => m[1]);
  const scanner = scanners.length ? mode(scanners) : null;
  const advanced = ADVANCED.filter(([, re]) => re.test(src)).map(([name]) => name);
  const comments = [...src.matchAll(/\/\/(.*)$|\/\*([\s\S]*?)\*\//gm)].map((m) => (m[1] ?? m[2] ?? '').trim());
  const englishComments = comments.filter((c) => (c.match(/[A-Za-z]{2,}/g) ?? []).length >= 3 && !/[\u0590-\u05FF]/.test(c)).length;
  const javadoc = /\/\*\*/.test(src);
  // rough "slips" a student makes: a statement line without ; , unbalanced brackets, misspelled keywords
  let slips = 0;
  for (const l of ls) {
    const t = l.trim();
    if (!t || t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue;
    if (/^(int|double|String|System\.|[a-z]\w*\s*(=|\+\+|--|\+=|-=))/.test(t) && !/[;{}]\s*(\/\/.*)?$/.test(t) && !/[,(]\s*$/.test(t)) slips += 1;
  }
  const bal = (o, c) => Math.abs((src.split(o).length - 1) - (src.split(c).length - 1));
  slips += bal('{', '}') + bal('(', ')');
  if (/\b(pubic|Sytem|Sysem|pritnln|printn|nextint|nextInt\s*;)/.test(src)) slips += 1;
  // indentation: share of non-empty lines indented by a multiple of 4 spaces (or tabs) — tidy code is near 1
  const indented = ls.filter((l) => l.trim());
  const tidy = indented.length ? indented.filter((l) => /^(\t*|( {4})*)\S/.test(l)).length / indented.length : 1;
  return { scanner, advanced, englishComments, javadoc, slips, tidy, lines: indented.length };
}

function mode(xs) {
  const c = new Map();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

export function textFeatures(text) {
  const s = String(text ?? '');
  return {
    markdown: /(^|\n)\s*(#{1,6}\s|[-*]\s|\d+\.\s)|\*\*[^*]+\*\*/.test(s),
    len: squash(s).length,
    english: (s.match(/[A-Za-z]{3,}/g) ?? []).length,
  };
}

// ---------------- 6 similarity ----------------
const tokens = (code) => String(code ?? '').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  .match(/[A-Za-z_]\w*|\d+|==|!=|<=|>=|&&|\|\||[^\s\w]/g) ?? [];
function shingles(toks, k = 4) {
  const out = new Set();
  for (let i = 0; i + k <= toks.length; i++) out.add(toks.slice(i, i + k).join(' '));
  return out;
}
export function similarity(a, b) {
  const A = shingles(tokens(a)); const B = shingles(tokens(b));
  if (A.size < 8 || B.size < 8) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter += 1;
  return inter / (A.size + B.size - inter);
}

// ---------------- 7 growth ----------------
// The biggest jump between two snapshots in a row (the first one is compared with the starter code).
export function growthStats(snapshots, starter, finalContent) {
  const seq = [starter ?? '', ...(snapshots ?? []).map((s) => s.content), finalContent ?? ''];
  const lens = seq.map((x) => ownLen(x, starter));
  let maxJump = 0;
  for (let i = 1; i < lens.length; i++) maxJump = Math.max(maxJump, lens[i] - lens[i - 1]);
  return { steps: (snapshots ?? []).length, maxJump, finalLen: lens[lens.length - 1] };
}

// ---------------- the estimate ----------------
// ctx: {
//   aq: { question_type, starter_code }, content, activity (row | null), studentId,
//   ownOther: [content of the same student's other answers in this assignment],
//   classAnswers: [{ studentId, name, content, activity }] other students' answers to THIS question,
//   classStyleAnswers: [{ studentId, content }] everyone's code answers in this assignment (for class habits),
//   snapshots: [{ taken_at, content }] | null (null = not loaded)
// }
export function aiSignals(ctx) {
  const { aq, content, activity: a } = ctx;
  const starter = aq.starter_code ?? '';
  const isCode = aq.question_type === 'code';
  const len = Math.max(1, ownLen(content, starter));
  const reasons = [];
  const legit = [];
  const notes = [];   // what could not be checked (not a sign either way)
  const add = (family, strength, text) => reasons.push({ family, strength, text });

  // ---- 1-3 process (counters from the student's browser)
  if (a) {
    const v2 = (a.typed_chars ?? 0) + (a.q_paste_chars ?? 0) + (a.app_paste_chars ?? 0) + (a.ext_pasted_chars ?? 0) > 0;
    if (!v2 && (a.paste_count ?? 0) > 0) notes.push(`${a.paste_count === 1 ? 'הדבקה אחת' : `${a.paste_count} הדבקות`}, מקור לא ידוע`);
    if ((a.q_paste_chars ?? 0) > 0) legit.push(`הדבקה מהשאלה עצמה: ${a.q_paste_chars} תווים, לא נספרת`);
    if ((a.app_paste_chars ?? 0) > 0) legit.push(`העתקה מתוך האתר (שיעורון, לוח או תשובה שלו): ${a.app_paste_chars} תווים, לא נספרת`);
    const ext = a.ext_pasted_chars ?? 0;
    const extMax = a.ext_max_paste_chars ?? 0;
    if (extMax >= 80 && extMax >= 0.5 * len) add('process', STRONG, `הדבקה אחת מבחוץ של ${extMax} תווים, ${pct(extMax, len)} מהתשובה`);
    else if (ext >= 60 && ext >= 0.4 * len) add('process', MEDIUM, `${pct(ext, len)} מהתשובה הודבקו מבחוץ (${a.ext_paste_count} הדבקות)`);
    if (ext >= 60) {
      const kept = (a.ext_kept_chars ?? 0) / ext;
      if (kept >= 0.8 && (a.typed_chars ?? 0) < 0.3 * len) add('process', STRONG, 'מה שהודבק מבחוץ נשאר כמעט בלי שינוי');
      else if (kept <= 0.3) legit.push('שינה את רוב מה שהדביק מבחוץ');
    }
    if ((a.return_paste_max_chars ?? 0) >= 60) add('process', STRONG, `הדביק ${a.return_paste_max_chars} תווים מיד אחרי שחזר לחלון`);
    if (v2 && (a.typed_chars ?? 0) >= 0.7 * len) legit.push('רוב התשובה הוקלדה');
  }

  // ---- 4 time vs class
  const peers = (ctx.classAnswers ?? []).filter((p) => p.activity?.active_seconds > 0 && p.content);
  if (a?.active_seconds > 0 && peers.length >= 3) {
    const medActive = median(peers.map((p) => p.activity.active_seconds));
    const medLen = median(peers.map((p) => ownLen(p.content, starter)));
    if (medActive && a.active_seconds < 0.3 * medActive && len >= 0.7 * (medLen ?? 0) && len >= 60) {
      add('time', MEDIUM, `עבד ${mins(a.active_seconds)} על השאלה, כשאצל הכיתה החציון ${mins(medActive)}`);
    }
  }

  // ---- 5 style vs self and class (code)
  if (isCode && content) {
    const f = codeFeatures(content);
    const own = (ctx.ownOther ?? []).map((c) => codeFeatures(c)).filter((x) => x.lines > 0);
    const cls = (ctx.classStyleAnswers ?? []).filter((x) => x.studentId !== ctx.studentId).map((x) => codeFeatures(x.content));
    const classScanner = mode2(cls.map((x) => x.scanner).filter(Boolean));
    const ownScanner = mode2(own.map((x) => x.scanner).filter(Boolean));
    if (f.scanner && classScanner && f.scanner !== classScanner && (!ownScanner || ownScanner !== f.scanner)) {
      add('style', MEDIUM, `קולט עם ${f.scanner} כשבכיתה${ownScanner ? ' וגם בשאר התשובות שלו' : ''} כותבים ${ownScanner ?? classScanner}`);
    }
    const rare = f.advanced.filter((name) => cls.filter((x) => x.advanced.includes(name)).length <= 1);
    if (rare.length) add('style', rare.length >= 2 ? STRONG : MEDIUM, `משתמש ב־${rare.join(', ')}, שכמעט אף אחד בכיתה לא משתמש בהם`);
    if (f.englishComments >= 1 || f.javadoc) add('style', MEDIUM, 'הערות הסבר באנגלית בתוך הקוד');
    const ownSlips = median(own.map((x) => x.slips));
    if (f.lines >= 5 && f.slips === 0 && f.tidy === 1 && ownSlips !== null && ownSlips >= 2) {
      add('style', MEDIUM, 'קוד נקי ומסודר לגמרי, בשונה משאר התשובות שלו שיש בהן טעויות');
    }
    if (f.slips >= 2) legit.push('יש בקוד טעויות קטנות טבעיות');
  } else if (!isCode && content) {
    const f = textFeatures(content);
    const ownLens = (ctx.ownOther ?? []).map((c) => textFeatures(c).len);
    const classF = (ctx.classAnswers ?? []).map((p) => textFeatures(p.content));
    if (f.markdown && classF.filter((x) => x.markdown).length <= 1) add('style', MEDIUM, 'עיצוב של כותרות, הדגשות או רשימות, שאין אצל שאר הכיתה');
    const medOwn = median(ownLens);
    const medClass = median(classF.map((x) => x.len));
    if (medOwn && medClass && f.len >= 4 * medOwn && f.len >= 3 * medClass && f.len >= 200) add('style', MEDIUM, 'תשובה ארוכה פי כמה מהרגיל אצלו ואצל הכיתה');
  }

  // ---- 6 similarity to another student
  if (content && len >= 60) {
    let best = null;
    for (const p of ctx.classAnswers ?? []) {
      if (!p.content || p.studentId === ctx.studentId) continue;
      const s = similarity(ownText(content, starter), ownText(p.content, starter));
      if (!best || s > best.s) best = { s, name: p.name };
    }
    if (best && best.s >= 0.75) add('similar', best.s >= 0.9 ? STRONG : MEDIUM, `דומה מאוד לתשובה של ${best.name} (${Math.round(best.s * 100)}%)`);
  }

  // ---- 7 growth
  let growth = null;
  // no snapshot at all = the answer was written before snapshots existed (or in under 30 s): nothing to compare, so
  // tool 7 says nothing rather than read "starter code → final answer" as one jump
  if (ctx.snapshots?.length) {
    growth = growthStats(ctx.snapshots, starter, content);
    const explained = (a?.q_paste_chars ?? 0) + (a?.app_paste_chars ?? 0);
    // a snapshot is taken every 30 s of work, so a step of 100+ characters is more than a pupil types in that time
    if (growth.maxJump >= 100 && growth.maxJump >= 0.5 * len && growth.maxJump > explained) {
      add('growth', STRONG, `${pct(growth.maxJump, len)} מהתשובה הופיעו בבת אחת`);
    } else if (growth.steps >= 4) legit.push(`הקוד נבנה בהדרגה (${growth.steps} שלבים)`);
  }

  const recorded = Boolean(a) && ((a.typed_chars ?? 0) + (a.q_paste_chars ?? 0) + (a.app_paste_chars ?? 0) + (a.ext_pasted_chars ?? 0) > 0);
  if (!recorded && !ctx.snapshots?.length) notes.push('נכתבה לפני עדכון הזיהוי (28.12): אין מקור הדבקה ואין שחזור כתיבה');

  const families = new Map();
  for (const r of reasons) families.set(r.family, (families.get(r.family) ?? 0) + r.strength);
  const points = [...families.values()].reduce((x, y) => x + Math.min(y, 3), 0);
  const nFam = families.size;
  // style is the one family that may reach "medium" alone, and only when it is very clear (3+ separate reasons): a pupil who
  // retypes an AI answer leaves no paste trace, but still writes like the AI (3+ separate style reasons)
  const strongStyle = reasons.filter((r) => r.family === 'style').length >= 3;
  const level = nFam >= 3 && points >= 4 ? 'high' : (nFam >= 2 && points >= 2) || strongStyle ? 'medium' : 'low';
  return { level, points, families: [...families.keys()], reasons, legit, notes, growth };
}

function mode2(xs) { return xs.length ? mode(xs) : null; }
const pct = (x, of) => `${Math.min(100, Math.round((100 * x) / Math.max(1, of)))}%`;
const mins = (sec) => (sec < 60 ? 'פחות מדקה' : `${Math.round(sec / 60)} דק׳`);

const ORDER = { low: 0, medium: 1, high: 2 };
// The student's highest level in the assignment, and how many answers reached it.
export function summarize(results) {
  const list = results.filter(Boolean);
  if (!list.length) return null;
  const top = list.reduce((m, r) => (ORDER[r.level] > ORDER[m] ? r.level : m), 'low');
  // withSigns: answers that have at least one sign (a low level can still have one)
  return { level: top, count: list.filter((r) => r.level === top).length, total: list.length, withSigns: list.filter((r) => r.reasons.length > 0).length };
}

// Builds the inputs of aiSignals() for every question of one student, from the review screen's data.
//   data: fetchReviewData() result · studentId · snapshots: rows for this student ({ assignment_question_id, taken_at, content }) | null
// Returns Map(aqId → result) for the questions the student has submitted.
export function studentSignals(data, studentId, snapshots) {
  const latest = new Map(); // `${sid}:${aqId}` → content
  const answerKey = new Map(data.answers.map((a) => [a.id, `${a.student_id}:${a.assignment_question_id}`]));
  for (const s of data.submissions) {
    const k = answerKey.get(s.answer_id);
    if (k) latest.set(k, s.content ?? '');
  }
  const names = new Map(data.students.map((s) => [s.id, s.full_name]));
  const act = (sid, aqId) => (data.activity ?? []).find((r) => r.student_id === sid && r.assignment_question_id === aqId) ?? null;
  const codeQs = data.questions.filter((q) => q.question_type === 'code');
  const classStyleAnswers = [];
  for (const q of codeQs) for (const s of data.students) {
    const c = latest.get(`${s.id}:${q.id}`);
    if (c) classStyleAnswers.push({ studentId: s.id, content: c });
  }
  const out = new Map();
  for (const q of data.questions) {
    const content = latest.get(`${studentId}:${q.id}`);
    if (content === undefined) continue;
    const ownOther = data.questions.filter((o) => o.id !== q.id && o.question_type === q.question_type)
      .map((o) => latest.get(`${studentId}:${o.id}`)).filter((c) => c !== undefined);
    const classAnswers = data.students.filter((s) => s.id !== studentId && latest.has(`${s.id}:${q.id}`))
      .map((s) => ({ studentId: s.id, name: names.get(s.id), content: latest.get(`${s.id}:${q.id}`), activity: act(s.id, q.id) }));
    const snaps = snapshots ? snapshots.filter((x) => x.assignment_question_id === q.id) : null;
    out.set(q.id, aiSignals({ aq: q, content, activity: act(studentId, q.id), studentId, ownOther, classAnswers, classStyleAnswers, snapshots: snaps }));
  }
  return out;
}

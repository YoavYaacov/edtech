// Turns an existing question whose text is written as parts ("**א.** … **ב.** …") into real parts.
// Pure functions only: the editor shows the result to the teacher, and nothing is saved until Save.
import { emptyPart } from './PartsEditor';

export const LETTERS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט', 'י'];

const nl = (s) => (s ?? '').replace(/\r\n?/g, '\n');
const tidy = (s) => s.replace(/^[\s ]+|[\s ]+$/g, '');

// A marker is "**א.**" (bold, anywhere unless lineStart is set), "**א. label**", or "א." at the start of a line.
// Only the run א, ב, ג … in order counts, so a stray "ב." inside a sentence doesn't break the text.
function findMarkers(text, { lineStart }) {
  // The bold form may carry a label inside the same bold, as "**א. גבר בלי משקפיים:**" or "**ב. i.**".
  const re = /\*\*\s*([א-י])\s*[.)]\s*(\*\*)?|(^|\n)[ \t]*([א-י])[.)][ \t]/g;
  const found = [];
  let m;
  while ((m = re.exec(text))) {
    const bold = m[1] != null;
    const letter = bold ? m[1] : m[4];
    let start = m.index;
    if (!bold && m[3]) start += m[3].length;
    if (bold && lineStart) {
      const before = text.slice(0, start);
      if (before.length && !/\n[ \t]*$/.test(before)) continue;
    }
    // open: the bold goes on after the letter, so the part's text has to reopen it
    found.push({ letter, start, end: m.index + m[0].length, open: bold && m[2] == null });
  }
  const run = [];
  for (const f of found) if (f.letter === LETTERS[run.length]) run.push(f);
  return run;
}

// { pre, parts: [text, …] } or null when there are fewer than two parts.
export function splitByMarkers(text, { lineStart = false } = {}) {
  const src = nl(text);
  const marks = findMarkers(src, { lineStart });
  if (marks.length < 2) return null;
  return {
    pre: tidy(src.slice(0, marks[0].start)),
    parts: marks.map((mk, i) => {
      const text = tidy(src.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : src.length));
      return mk.open && text ? `**${text}` : text;
    }),
  };
}

// The import added a closing summary to many explanations; each part already has its own final answer.
const SUMMARY = /\n?[ \t]*\*\*תשובה סופית[^*\n]*\*\*[^\n]*(?:\n[^\n]*)*$/;
export const stripSummary = (s) => tidy(nl(s).replace(SUMMARY, ''));

// Which parts a hint speaks of: "סעיף ב", "ב ו-ג", or a hint that opens with "ב:".
export function hintParts(hint, count) {
  const s = nl(hint);
  const letters = new Set();
  const take = (l) => { const i = LETTERS.indexOf(l); if (i >= 0 && i < count) letters.add(i); };
  for (const m of s.matchAll(/(?:סעיף|סעיפים)\s+[א-י](?![א-ת])(?:\s*(?:,|ו[-־]?)\s*[א-י](?![א-ת]))*/g)) {
    m[0].replace(/^(?:סעיף|סעיפים)\s+/, '').split(/\s*(?:,|ו[-־]?)\s*/).forEach(take);
  }
  const lead = s.match(/^\s*(?:\*\*)?[א-י](?:\s*(?:,|ו[-־]?)\s*[א-י])*(?:\*\*)?\s*[:.]/);
  if (lead) lead[0].replace(/[*:.\s]/g, ' ').trim().split(/\s*(?:,|ו[-־]?|\s)\s*/).forEach(take);
  return [...letters].sort((a, b) => a - b);
}

// The whole plan. Returns { ok: false, reason } or { ok: true, stem, parts, notes }.
// reason: 'none' (no run of markers in the text), 'hasParts' (the question already has parts), 'tooMany'.
export function planSplit({ body_md, final_answer_md, explanation_md, hints = [], existingParts = 0 }) {
  if (existingParts > 0) return { ok: false, reason: 'hasParts' };
  const body = splitByMarkers(body_md, { lineStart: true });
  if (!body) return { ok: false, reason: 'none' };
  const n = body.parts.length;
  if (n > LETTERS.length) return { ok: false, reason: 'tooMany' };

  const parts = body.parts.map((text) => ({ ...emptyPart(), body_md: text }));
  // Each of the two is 'split' (one piece per part), 'whole' (could not be split, so all of it went to the
  // first part for the teacher to divide) or 'none' (it was empty).
  const notes = { finalAnswer: 'none', explanation: 'none', hintsLeft: 0 };

  const finText = tidy(nl(final_answer_md));
  const fin = splitByMarkers(finText);
  if (fin && fin.parts.length === n) {
    fin.parts.forEach((t, i) => { parts[i].final_answer_md = t; });
    notes.finalAnswer = 'split';
  } else if (finText) {
    parts[0].final_answer_md = finText;
    notes.finalAnswer = 'whole';
  }

  const expText = stripSummary(explanation_md);
  const exp = splitByMarkers(expText);
  if (exp && exp.parts.length === n) {
    exp.parts.forEach((t, i) => { parts[i].explanation_md = t; });
    if (exp.pre) parts[0].explanation_md = `${exp.pre}\n\n${parts[0].explanation_md}`.trim();
    notes.explanation = 'split';
  } else if (expText) {
    parts[0].explanation_md = tidy(nl(explanation_md));
    notes.explanation = 'whole';
  }

  // A hint goes to every part it names, or to the first part when it names none. Each part holds three.
  const slots = parts.map(() => []);
  hints.map((h) => nl(h).trim()).filter(Boolean).forEach((h) => {
    const named = hintParts(h, n);
    (named.length ? named : [0]).forEach((i) => {
      if (slots[i].length < 3) slots[i].push(h); else notes.hintsLeft += 1;
    });
  });
  slots.forEach((list, i) => { parts[i].hints = [0, 1, 2].map((k) => list[k] ?? ''); });

  return { ok: true, stem: body.pre, parts, notes };
}

// A gentle look at a student's Java / C# answer before it is submitted: brackets that are never closed (or closed
// without being opened) and lines that probably miss their ";". It only POINTS at places; it never fixes anything and
// never blocks a submission. The ";" check is a heuristic, so it stays quiet whenever a line could legitimately end
// without one (headers followed by "{", if/for/while without braces, labels, continued expressions, …).
//
// findCodeIssues(code) → [{ line (1-based), kind: 'unclosed' | 'unopened' | 'semicolon', ch }], in line order.

const OPEN = { '{': '}', '(': ')', '[': ']' };
const CLOSE = { '}': '{', ')': '(', ']': '[' };
export const MAX_ISSUES = 6;

// Structural characters outside comments and strings, and per line its code with comments removed and string
// contents replaced by "" (so the last character of a line can be read safely).
export function scanCode(text) {
  const s = String(text ?? '').replace(/\r\n?/g, '\n');
  const marks = [];
  const lines = [''];
  let ln = 0;
  let i = 0;
  const n = s.length;
  const nl = () => { ln += 1; lines[ln] = ''; };
  while (i < n) {
    const c = s[i];
    if (c === '\n') { nl(); i += 1; continue; }
    if (c === '/' && s[i + 1] === '/') { while (i < n && s[i] !== '\n') i += 1; continue; }
    if (c === '/' && s[i + 1] === '*') {
      i += 2;
      while (i < n && !(s[i] === '*' && s[i + 1] === '/')) { if (s[i] === '\n') nl(); i += 1; }
      i += 2; lines[ln] += ' '; continue;
    }
    if (c === '"' && s[i + 1] === '"' && s[i + 2] === '"') {   // Java text block
      i += 3;
      while (i < n && !(s[i] === '"' && s[i + 1] === '"' && s[i + 2] === '"')) { if (s[i] === '\\') i += 1; else if (s[i] === '\n') nl(); i += 1; }
      i += 3; lines[ln] += '""'; continue;
    }
    if ((c === '@' || c === '$') && (s[i + 1] === '"' || ((s[i + 1] === '@' || s[i + 1] === '$') && s[i + 2] === '"'))) {
      const verbatim = c === '@' || s[i + 1] === '@';
      i = s.indexOf('"', i) + 1;
      while (i < n) {
        if (verbatim && s[i] === '"' && s[i + 1] === '"') { i += 2; continue; }
        if (!verbatim && s[i] === '\\') { i += 2; continue; }
        if (s[i] === '"') break;
        if (s[i] === '\n') { if (!verbatim) break; nl(); }
        i += 1;
      }
      if (s[i] === '"') i += 1;
      lines[ln] += '""'; continue;
    }
    if (c === '"' || c === '\'') {
      i += 1;
      while (i < n && s[i] !== c && s[i] !== '\n') { if (s[i] === '\\') i += 1; i += 1; }
      if (s[i] === c) i += 1;
      lines[ln] += c + c; continue;
    }
    if (OPEN[c] || CLOSE[c] || c === ';') marks.push({ ch: c, pos: i, line: ln });
    lines[ln] += c;
    i += 1;
  }
  return { marks, lines };
}

const HEADER = /^(?:\}\s*)?(?:else\b|if\b|for\b|foreach\b|while\b|do\b|try\b|catch\b|finally\b|switch\b|using\s*\(|lock\b|fixed\b)/;
const DECL = /^(?:(?:public|private|protected|internal|static|final|abstract|sealed|partial|override|virtual|async|readonly|unsafe|extern|new)\s+)*(?:class|interface|enum|struct|record|namespace)\b/;
const NO_SEMI_START = /^(?:@|#|\[)/;                    // Java annotations, C# preprocessor lines and attributes
const OK_END = /[;{}(,[:]$|(?:[+\-*/%=<>!&|?^.~]|=>)$/;   // ends that never need ";" (or continue on the next line)
const CONTINUES = /^(?:[.+\-*/%?:&|^]|=>)/;             // a next line that continues this expression

function semicolonLines(lines) {
  const out = [];
  const code = lines.map((l) => l.trim());
  const nextCode = (k) => { for (let j = k + 1; j < code.length; j += 1) if (code[j]) return code[j]; return ''; };
  let paren = 0;
  for (let k = 0; k < code.length; k += 1) {
    const t = code[k];
    const before = paren;
    for (const ch of lines[k]) { if (ch === '(') paren += 1; else if (ch === ')') paren = Math.max(0, paren - 1); }
    if (!t || before > 0 || paren > 0) continue;        // inside a call/condition that spans lines
    if ((OK_END.test(t) && !/(?:\+\+|--)$/.test(t)) || NO_SEMI_START.test(t) || DECL.test(t)) continue;
    const next = nextCode(k);
    if (next.startsWith('{') || CONTINUES.test(next)) continue;
    // do { … } while (x) needs ";"; every other header (if / for / while / else / try …) does not
    if (HEADER.test(t) && !/^\}\s*while\b/.test(t)) continue;
    if (/^(?:case\b|default\b)/.test(t)) continue;
    // a method / constructor header on its own line (Allman) is followed by "{", handled above; a lambda or an
    // initializer list item before "}" is rare in class work, so a line followed by "}" still counts
    out.push(k);
  }
  return out;
}

export function findCodeIssues(code) {
  const text = String(code ?? '');
  if (!text.trim() || text.length > 60000) return [];
  const { marks, lines } = scanCode(text);
  const issues = [];
  const stack = [];
  for (const m of marks) {
    if (OPEN[m.ch]) stack.push(m);
    else if (CLOSE[m.ch]) {
      const top = stack[stack.length - 1];
      if (top && top.ch === CLOSE[m.ch]) stack.pop();
      else if (stack.some((x) => x.ch === CLOSE[m.ch])) {
        // a closer that skips over an opener: the skipped ones were never closed
        while (stack.length && stack[stack.length - 1].ch !== CLOSE[m.ch]) { const o = stack.pop(); issues.push({ line: o.line + 1, kind: 'unclosed', ch: o.ch }); }
        stack.pop();
      } else issues.push({ line: m.line + 1, kind: 'unopened', ch: m.ch });
    }
  }
  for (const m of stack) issues.push({ line: m.line + 1, kind: 'unclosed', ch: m.ch });
  // the ";" heuristic is only trustworthy when the brackets are balanced
  if (!issues.length) for (const k of semicolonLines(lines)) issues.push({ line: k + 1, kind: 'semicolon', ch: ';' });
  return issues.sort((a, b) => a.line - b.line).slice(0, MAX_ISSUES);
}

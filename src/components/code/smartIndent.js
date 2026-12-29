// Auto-indent for students' Java / C# (both brace styles), the same for both languages:
//  * Enter after "{" (or after a header like "if (x)", "class A", "void f()") starts the next line one step in;
//  * "{" typed on its own line sits under its header (Allman style), "}" sits under the line that opened its block;
//  * after the single statement of a braceless if / for / while / else, the next line comes back out.
// Why our own rule: the Java grammar's indentation puts an Allman "{" under a top-level class header one step too far,
// and with auto-closed brackets the brace never came back. One rule built on the brace structure fixes both languages.
import { EditorState } from '@codemirror/state';
import { indentService } from '@codemirror/language';
import { scanCode } from './codeChecks';

const CONTROL = /^(?:\}\s*)?(?:if|else|for|foreach|while|do)\b/;
const indentOf = (raw, unit) => {
  const ws = /^[ \t]*/.exec(raw)[0];
  let n = 0;
  for (const c of ws) n = c === '\t' ? n + unit - (n % unit) : n + 1;
  return n;
};
// a line that needs a body after it: a header (if / for / class / method …) or an unfinished expression
const opensNext = (t) => !!t && !/[;{}]$/.test(t) && !/^[@[#]/.test(t);   // not annotations, C# attributes, #region

// before: all text before the line being indented; after: the text on that line (after the cursor for Enter).
export function computeIndent(before, after, unit = 4) {
  const body = before.endsWith('\n') ? before.slice(0, -1) : before;
  if (!body.trim()) return 0;
  const raw = body.split('\n');
  const { marks, lines } = scanCode(body);
  const code = lines.map((l) => l.trim());
  const prevCode = (k) => { for (let j = k; j >= 0; j -= 1) if (code[j]) return j; return -1; };
  const p = prevCode(raw.length - 1);
  if (p < 0) return 0;
  const tp = code[p];
  const ip = indentOf(raw[p], unit);
  const now = String(after ?? '').trim();

  if (now.startsWith('}')) {
    // under the line that opened the block this brace closes
    const stack = [];
    for (const m of marks) { if (m.ch === '{') stack.push(m.line); else if (m.ch === '}') stack.pop(); }
    return stack.length ? indentOf(raw[stack[stack.length - 1]], unit) : Math.max(0, ip - unit);
  }
  if (tp.endsWith('{')) {
    // the block already has a comment line (e.g. starter code's "// your code here"): follow its indentation
    let q = raw.length - 1;
    while (q > p && !raw[q].trim()) q -= 1;
    return q > p ? indentOf(raw[q], unit) : ip + unit;
  }
  if (now.startsWith('{')) return ip;                       // Allman: under its header
  if (/^(?:case\b|default\b)/.test(now) && !/^(?:case\b|default\b).*:$/.test(tp)) return Math.max(0, ip - unit);
  if (opensNext(tp)) return ip + unit;
  // after the one statement of a braceless if / for / while / else: back to the header's level
  const pp = prevCode(p - 1);
  if (pp >= 0 && CONTROL.test(code[pp]) && opensNext(code[pp]) && !tp.startsWith('{')) return indentOf(raw[pp], unit);
  return ip;
}

export function smartIndent(unit = 4) {
  return [
    indentService.of((ctx, pos) => {
      const doc = ctx.state.doc;
      if (doc.length > 60000) return undefined;
      return computeIndent(doc.sliceString(0, pos), ctx.textAfterPos(pos, 1).split('\n')[0], unit);
    }),
    // re-indent a line as soon as it holds only "{", "{}" (auto-closed), "}" or a case label
    EditorState.languageData.of(() => [{ indentOnInput: /^\s*(?:\{\}?|\}|case\s.*:|default\s*:)$/ }]),
  ];
}

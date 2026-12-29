// Curly-brace structure of Java / C# code, for the block colours (blockColors.js, CodeBlock.jsx).
// Braces inside comments, strings and char literals are skipped. Pure and fast: student code is small,
// so the whole text is scanned on every change.
//
// scanBraces(text) → {
//   braces: [{ pos, depth, match }]   depth: the nesting level of the block the brace opens/closes (1 = outermost);
//                                     match: index of the partner brace in `braces`, or -1 when it has none
//   lineDepth: number[]               per line (0-based): the level the line's text sits in, for the block shading.
//                                     A line whose first character is "}" counts as the outer level (it closes the block).
// }
export const MAX_SCAN = 60000;

export function scanBraces(text) {
  const s = String(text ?? '');
  const braces = [];
  const stack = [];
  const lineDepth = [];
  if (s.length > MAX_SCAN) return { braces, lineDepth: s.split('\n').map(() => 0) };
  let depth = 0;
  let lineStart = true;      // still in the leading whitespace of the current line
  let curLine = 0;
  lineDepth[0] = null;
  const setLine = (d) => { if (lineDepth[curLine] == null) lineDepth[curLine] = d; };
  let i = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    if (c === '\n') {
      setLine(depth);
      curLine += 1; lineDepth[curLine] = null; lineStart = true; i += 1; continue;
    }
    if (lineStart && (c === ' ' || c === '\t' || c === '\r')) { i += 1; continue; }
    if (lineStart) { lineStart = false; setLine(c === '}' ? Math.max(0, depth - 1) : depth); }
    // comments
    if (c === '/' && s[i + 1] === '/') { while (i < n && s[i] !== '\n') i += 1; continue; }
    if (c === '/' && s[i + 1] === '*') {
      i += 2;
      while (i < n && !(s[i] === '*' && s[i + 1] === '/')) {
        if (s[i] === '\n') { setLine(depth); curLine += 1; lineDepth[curLine] = depth; }
        i += 1;
      }
      i += 2; continue;
    }
    // strings: Java text block """…""", C# verbatim @"…" ("" escapes), ordinary "…" and '…'
    if (c === '"' && s[i + 1] === '"' && s[i + 2] === '"') {
      i += 3;
      while (i < n && !(s[i] === '"' && s[i + 1] === '"' && s[i + 2] === '"')) {
        if (s[i] === '\\') i += 1;
        else if (s[i] === '\n') { setLine(depth); curLine += 1; lineDepth[curLine] = depth; }
        i += 1;
      }
      i += 3; continue;
    }
    if ((c === '@' && s[i + 1] === '"') || (c === '$' && s[i + 1] === '@' && s[i + 2] === '"') || (c === '@' && s[i + 1] === '$' && s[i + 2] === '"')) {
      i = s.indexOf('"', i) + 1;
      while (i < n) {
        if (s[i] === '"' && s[i + 1] === '"') { i += 2; continue; }
        if (s[i] === '"') break;
        if (s[i] === '\n') { setLine(depth); curLine += 1; lineDepth[curLine] = depth; }
        i += 1;
      }
      i += 1; continue;
    }
    if (c === '"' || c === '\'') {
      i += 1;
      while (i < n && s[i] !== c && s[i] !== '\n') { if (s[i] === '\\') i += 1; i += 1; }
      if (s[i] === c) i += 1;
      continue;
    }
    if (c === '{') {
      depth += 1;
      stack.push(braces.length);
      braces.push({ pos: i, depth, match: -1 });
    } else if (c === '}') {
      if (stack.length) {
        const open = stack.pop();
        braces[open].match = braces.length;
        braces.push({ pos: i, depth, match: open });
        depth -= 1;
      } else {
        braces.push({ pos: i, depth: 0, match: -1 });   // a "}" with no "{": shown as unmatched
      }
    }
    i += 1;
  }
  setLine(depth);
  for (let k = 0; k < lineDepth.length; k += 1) if (lineDepth[k] == null) lineDepth[k] = 0;
  return { braces, lineDepth };
}

// Block colours: very light pastel per level, cycling. Adjacent levels differ in hue AND lightness, and no pair relies
// on red vs green (blue, amber, purple, teal, pink, orange). Values live in tokens.css (light + dark).
export const LEVELS = 6;
export const levelOf = (depth) => ((Math.max(1, depth) - 1) % LEVELS) + 1;

// background-image for a line at `depth`: one band per level, each starting at that level's indent column, so nested
// blocks read as nested steps. `pad` is the line's left padding, `unit` the indent width in ch.
export function bandStyle(depth, pad = '6px', unit = 4) {
  if (!depth) return '';
  const layers = [];
  for (let k = depth; k >= 1; k -= 1) {
    const x = `calc(${pad} + ${(k - 1) * unit}ch)`;
    layers.push(`linear-gradient(to right, transparent ${x}, var(--code-block-${levelOf(k)}) ${x})`);
  }
  return layers.join(', ');
}

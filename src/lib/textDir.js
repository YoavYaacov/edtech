// Direction of a block of content text (a paragraph or list item of a question, section, hint or solution).
// Hebrew text is always right-to-left, even when it starts with a Latin letter ("**i.** מה ההסתברות…", "x גדול מ־5").
// A block with no Latin words at all (only a formula, inline code, numbers or punctuation) is right-to-left too,
// so a section that is just "$P(A)$." lines up with its neighbours. Only a block of plain English (no Hebrew)
// keeps the browser's own choice ('auto'), so an English sentence or a line of code typed in a chat still reads left to right.
const HEBREW = /[\u0590-\u05FF\uFB1D-\uFB4F]/;
const LATIN = /[A-Za-z]/;

export function textDir(prose) {
  const s = prose || '';
  if (HEBREW.test(s)) return 'rtl';
  if (!LATIN.test(s)) return 'rtl';
  return 'auto';
}

// The prose of a hast node (react-markdown's `node`): its text, leaving out inline code and KaTeX formulas,
// which are LTR islands of their own and say nothing about the paragraph's direction.
function isIsland(el) {
  if (el.tagName === 'code' || el.tagName === 'pre') return true;
  const cls = el.properties?.className;
  const list = Array.isArray(cls) ? cls : typeof cls === 'string' ? cls.split(/\s+/) : [];
  return list.some((c) => String(c).startsWith('katex'));
}

export function proseOf(node) {
  if (!node) return '';
  if (node.type === 'text') return node.value || '';
  if (node.type === 'element' && isIsland(node)) return '';
  return (node.children || []).map(proseOf).join('');
}

export function nodeDir(node) {
  return textDir(proseOf(node));
}

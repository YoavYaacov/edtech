// E1 — paste handling: turns clipboard HTML (Word, Google Docs, web pages) into the editor's Markdown.
// Whitelist only: anything not listed contributes its text and nothing else (no styles, classes, scripts, images).
// Formulas are never guessed: KaTeX/MathML copied from a page falls back to its TeX annotation when present.

const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'PRE', 'BLOCKQUOTE', 'TABLE', 'TR']);
const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'META', 'TITLE', 'IMG', 'SVG', 'IFRAME', 'OBJECT']);

function safeHref(href) {
  const h = (href || '').trim();
  return /^(https?:|mailto:)/i.test(h) ? h : '';
}

function inlineWrap(mark, text) {
  const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
  return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : text;
}

function styleMarks(el, text) {
  // Google Docs / Word wrap formatting in <span style="font-weight:700"> instead of <b>.
  const st = (el.getAttribute('style') || '').toLowerCase();
  let out = text;
  if (/font-weight:\s*(bold|[6-9]00)/.test(st)) out = inlineWrap('**', out);
  if (/font-style:\s*italic/.test(st)) out = inlineWrap('*', out);
  if (/text-decoration[^;]*line-through/.test(st)) out = inlineWrap('~~', out);
  else if (/text-decoration[^;]*underline/.test(st)) out = inlineWrap('++', out);
  return out;
}

function walk(node, ctx) {
  if (node.nodeType === 3) return node.nodeValue.replace(/\s+/g, ' ');
  if (node.nodeType !== 1) return '';
  const tag = node.tagName;
  if (SKIP.has(tag.toUpperCase())) return '';
  const kids = () => Array.from(node.childNodes).map((c) => walk(c, ctx)).join('');

  const tex = node.matches?.('.katex, math') ? node.querySelector('annotation[encoding="application/x-tex"]') : null;
  if (tex) return `$${tex.textContent.trim()}$`;
  if (node.matches?.('.katex-html')) return '';

  switch (tag) {
    case 'B': case 'STRONG': return inlineWrap('**', kids());
    case 'I': case 'EM': return inlineWrap('*', kids());
    case 'U': return inlineWrap('++', kids());
    case 'S': case 'DEL': case 'STRIKE': return inlineWrap('~~', kids());
    case 'CODE': return node.parentElement?.tagName === 'PRE' ? kids() : `\`${node.textContent}\``;
    case 'BR': return '\n';
    case 'A': {
      const href = safeHref(node.getAttribute('href'));
      const text = kids().trim();
      return href && text ? `[${text}](${href})` : kids();
    }
    case 'PRE': return `\n\n\`\`\`\n${node.textContent.replace(/\n$/, '')}\n\`\`\`\n\n`;
    case 'UL': case 'OL': {
      const ordered = tag === 'OL';
      const items = Array.from(node.children).filter((c) => c.tagName === 'LI');
      const depth = ctx.depth;
      const lines = items.map((li, i) => {
        const body = Array.from(li.childNodes).map((c) => walk(c, { depth: depth + 1 })).join('').trim().replace(/\n+/g, (m) => (m.length > 1 ? '\n' : m));
        const bullet = ordered ? `${i + 1}. ` : '- ';
        return `${'  '.repeat(depth)}${bullet}${body.replace(/\n(?=\s*(?:[-]|\d+\.) )/g, '\n')}`;
      });
      return `\n\n${lines.join('\n')}\n\n`;
    }
    case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6': {
      // headings in the editor are plain emphasis: a pasted title should not become a giant heading in a student answer
      const t = kids().trim();
      return t ? `\n\n${inlineWrap('**', t)}\n\n` : '';
    }
    case 'BLOCKQUOTE': return `\n\n${kids().trim().split('\n').map((l) => `> ${l}`).join('\n')}\n\n`;
    case 'TD': case 'TH': return `${kids().trim()}  `;
    default: {
      const inner = tag === 'SPAN' || tag === 'FONT' ? styleMarks(node, kids()) : kids();
      return BLOCK.has(tag) ? `\n\n${inner.trim()}\n\n` : inner;
    }
  }
}

export function htmlToMarkdown(html) {
  if (!html || typeof DOMParser === 'undefined') return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Google Docs wraps everything in <b style="font-weight:normal" id="docs-internal-guid-...">: not bold.
  doc.querySelectorAll('b[id^="docs-internal-guid"]').forEach((b) => b.replaceWith(...b.childNodes));
  return walk(doc.body, { depth: 0 })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ {2,}/g, ' ')
    .trim();
}

// Should the pasted HTML be converted at all? Plain-text pastes (and code copied from an editor, which carries
// monospace styling but no structure) keep the browser's default behaviour so code and formulas are never altered.
export function shouldConvert(html) {
  if (!html) return false;
  return /<(b|strong|i|em|u|s|del|strike|a|ul|ol|li|h[1-6]|blockquote|table)[\s>]/i.test(html)
    || /font-weight:\s*(bold|[6-9]00)|font-style:\s*italic|text-decoration/i.test(html);
}

// E1 — keeps line breaks of plain-text content (older posts, comments and answers were written without Markdown):
// a single newline inside a paragraph becomes a hard break. Code and math are other node types and stay untouched.
function visit(node) {
  if (!node.children) return;
  const out = [];
  for (const c of node.children) {
    if (c.type === 'text' && c.value.includes('\n')) {
      c.value.split('\n').forEach((part, i) => {
        if (i > 0) out.push({ type: 'break' });
        if (part) out.push({ type: 'text', value: part });
      });
    } else { visit(c); out.push(c); }
  }
  node.children = out;
}
export default function remarkBreaks() { return (tree) => visit(tree); }

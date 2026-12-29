import { scanBraces, levelOf, bandStyle } from './braceScan';
import styles from './CodeLines.module.css';

// Read-only code with the same block colours as the editor (blockColors.js): goes INSIDE a <pre dir="ltr">.
// Each line is a block row carrying its nesting band; braces get their level colour. The text itself is unchanged
// (rows are blocks, so copying gives one line per row).
export default function CodeLines({ text }) {
  const src = String(text ?? '').replace(/\n$/, '');
  const { braces, lineDepth } = scanBraces(src);
  const byPos = new Map(braces.map((b) => [b.pos, b]));
  const rows = [];
  let start = 0;
  src.split('\n').forEach((line, li) => {
    const parts = [];
    let last = 0;
    for (let i = 0; i < line.length; i += 1) {
      const b = byPos.get(start + i);
      if (!b) continue;
      if (i > last) parts.push(line.slice(last, i));
      parts.push(<span key={i} className={b.match < 0 ? `${styles.brace} ${styles.unmatched}` : `${styles.brace} ${styles[`l${levelOf(b.depth)}`]}`}>{line[i]}</span>);
      last = i + 1;
    }
    if (last < line.length) parts.push(line.slice(last));
    const d = lineDepth[li] ?? 0;
    rows.push(<span key={li} className={styles.line} style={d ? { backgroundImage: bandStyle(d, '0px') } : undefined}>{parts}</span>);
    start += line.length + 1;
  });
  return <code className={styles.code} dir="ltr">{rows}</code>;
}

import { useEffect, useRef, useState } from 'react';
import styles from './Badge.module.css';

// tone: lavender | sky | mint | peach | butter | rose | neutral
// R1B-3: ONE compact size for every tag (difficulty, source, type, status, coverage…). Colour carries the meaning,
// never the dimensions: fixed height, padding, font size/weight, line-height and radius live in Badge.module.css.
export default function Badge({ tone = 'neutral', icon: Icon, children }) {
  // a status that CHANGES after the first paint pulses once (no animation on the initial render of a list)
  const text = typeof children === 'string' || typeof children === 'number' ? String(children) : null;
  const prev = useRef(text);
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    if (text !== null && prev.current !== null && prev.current !== text) setChanges((n) => n + 1);
    prev.current = text;
  }, [text]);
  return (
    <span key={changes} className={`${styles.badge} ${changes ? 'motion-change' : ''}`} data-tone={tone}>
      {Icon && <Icon size={12} aria-hidden="true" />}
      <span className={styles.text}>{children}</span>
    </span>
  );
}

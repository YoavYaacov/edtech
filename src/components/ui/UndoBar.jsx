import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Undo2 } from 'lucide-react';
import { common } from '../../i18n/he';
import styles from './UndoBar.module.css';

// A quiet bar at the bottom of the screen that offers to undo the last action for a short time (Yoav 31.12: a question
// was removed from an assignment by mistake). It shows a ring and the seconds left; the time stops while the pointer is
// over the bar or the keyboard is on it, so nobody loses the chance while reaching for the button. When the time runs
// out onExpire() runs and the bar leaves. `restartKey`: change it to start the full time again (e.g. a second removal).
// Rendered in a portal to <body> so a transformed page container can never move it.
export default function UndoBar({ open, message, seconds = 20, restartKey, onUndo, onExpire, busy = false, undoLabel = common.undo }) {
  const total = seconds * 1000;
  const [left, setLeft] = useState(total);
  const [paused, setPaused] = useState(false);
  const deadline = useRef(0);
  const expire = useRef(onExpire);
  expire.current = onExpire;

  // a new action (or a new opening) starts the full time again
  useEffect(() => { if (open) { setLeft(total); deadline.current = Date.now() + total; } }, [open, restartKey, total]);

  useEffect(() => {
    if (!open || paused || busy) return undefined;
    deadline.current = Date.now() + left;
    const h = setInterval(() => {
      const ms = Math.max(0, deadline.current - Date.now());
      setLeft(ms);
      if (ms === 0) { clearInterval(h); expire.current?.(); }
    }, 200);
    return () => clearInterval(h);
    // `left` is read only when the clock (re)starts, so a pause keeps the time that was left
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, paused, busy, restartKey]);

  if (!open || typeof document === 'undefined') return null;
  const secs = Math.ceil(left / 1000);
  const R = 13; const C = 2 * Math.PI * R;
  return createPortal(
    <div className={styles.host}>
      <div className={styles.bar}
        onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false); }}>
        <span className={styles.clock} aria-hidden="true" data-paused={paused || undefined}>
          <svg viewBox="0 0 32 32" className={styles.ring}>
            <circle cx="16" cy="16" r={R} className={styles.track} />
            <circle cx="16" cy="16" r={R} className={styles.fill} strokeDasharray={C} strokeDashoffset={C * (1 - left / total)} />
          </svg>
          <span className={styles.secs}>{secs}</span>
        </span>
        {/* only the message is announced, once; the seconds change every second and would be noise */}
        <span className={styles.text} role="status">{message}</span>
        <button type="button" className={styles.undo} onClick={onUndo} disabled={busy} aria-busy={busy || undefined}>
          <Undo2 size={16} aria-hidden="true" />{undoLabel}
        </button>
      </div>
    </div>,
    document.body,
  );
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styles from './Tooltip.module.css';

// Shared tooltip. It is rendered in a PORTAL (document.body, or the open modal <dialog> that holds the trigger, because
// a modal dialog lives in the top layer and would otherwise cover it), positioned with fixed coordinates, so a list or
// card with `overflow: hidden` can never clip it. It is kept inside the viewport, flips above when there is no room
// below, and does not depend on text direction (it is placed from the trigger's measured box).
// Shown on mouse hover, keyboard focus (focus-visible) and a touch long-press; hidden on Esc, scroll, blur, leave.
const chain = (own, theirs) => (e) => { theirs?.(e); if (!e.defaultPrevented) own(e); };
const hoverCapable = () => typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover)').matches;
function focusVisible(el) { try { return el.matches(':focus-visible'); } catch { return true; } }

export function useTooltip(label, { disabled = false, rest = {} } = {}) {
  const [shown, setShown] = useState(null); // { rect, host }
  const timers = useRef({ press: 0, hide: 0 });
  const show = useCallback((el) => {
    if (disabled || !el) return;
    setShown({ rect: el.getBoundingClientRect(), host: el.closest('dialog[open]') ?? document.body });
  }, [disabled]);
  const hide = useCallback(() => { clearTimeout(timers.current.press); clearTimeout(timers.current.hide); setShown(null); }, []);

  useEffect(() => {
    if (!shown) return undefined;
    const off = () => setShown(null);
    window.addEventListener('scroll', off, true); window.addEventListener('resize', off);
    return () => { window.removeEventListener('scroll', off, true); window.removeEventListener('resize', off); };
  }, [shown]);
  useEffect(() => () => { clearTimeout(timers.current.press); clearTimeout(timers.current.hide); }, []);

  const triggerProps = {
    onMouseEnter: chain((e) => { if (hoverCapable()) show(e.currentTarget); }, rest.onMouseEnter),
    onMouseLeave: chain(hide, rest.onMouseLeave),
    onFocus: chain((e) => { if (focusVisible(e.currentTarget)) show(e.currentTarget); }, rest.onFocus),
    onBlur: chain(hide, rest.onBlur),
    onKeyDown: chain((e) => { if (e.key === 'Escape') hide(); }, rest.onKeyDown),
    onClick: chain(hide, rest.onClick),
    onTouchStart: chain((e) => {
      const el = e.currentTarget; clearTimeout(timers.current.press);
      timers.current.press = setTimeout(() => { show(el); timers.current.hide = setTimeout(hide, 1800); }, 450);
    }, rest.onTouchStart),
    onTouchEnd: chain(() => clearTimeout(timers.current.press), rest.onTouchEnd),
    onTouchCancel: chain(() => clearTimeout(timers.current.press), rest.onTouchCancel),
  };
  const node = shown ? createPortal(<Bubble label={label} rect={shown.rect} />, shown.host) : null;
  return { triggerProps, node };
}

function Bubble({ label, rect }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const w = el.offsetWidth; const h = el.offsetHeight; const gap = 6; const edge = 8;
    const left = Math.min(Math.max(rect.left + rect.width / 2 - w / 2, edge), Math.max(edge, window.innerWidth - w - edge));
    const below = rect.bottom + gap;
    const top = below + h > window.innerHeight - edge && rect.top - gap - h >= edge ? rect.top - gap - h : below;
    setPos({ left, top });
  }, [rect, label]);
  return (
    <span ref={ref} role="tooltip" className={styles.tip} data-ready={pos ? '' : undefined}
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0 }}>{label}</span>
  );
}

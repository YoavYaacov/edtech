import { useEffect, useRef } from 'react';

// Finger swipe between the bottom-bar destinations (phone only, ✅ Yoav 23.12): on a destination's main screen, a
// sideways drag moves the screen with the finger; let go far enough (or with a quick flick) and the next destination
// slides in, otherwise the screen springs back. RTL: the bar runs right-to-left, so dragging to the right brings the
// next destination (the one to the left), dragging to the left the previous one.
// Never starts on things that use sideways movement themselves: fields and editors (incl. the math editor), sliders,
// sortable drag handles, videos and frames, anything that scrolls sideways, open dialogs, or the screen edges (where
// Android's own back gesture lives). A vertical scroll stays a scroll.

const NO_SWIPE = [
  'input', 'textarea', 'select', '[contenteditable=""]', '[contenteditable="true"]', 'math-field', '.cm-editor',
  'iframe', 'video', 'audio', 'canvas', '[draggable="true"]', '[data-no-swipe]', '[role="slider"]',
].join(',');
const EDGE = 18; // px at each screen edge left to the system's back gesture
const SLOP = 10; // px before deciding between a sideways swipe and a scroll

export function swipeBlocked(target, boundary) {
  if (typeof document !== 'undefined' && document.querySelector('dialog[open], [aria-modal="true"]')) return true;
  for (let el = target; el && el !== boundary && el.nodeType === 1; el = el.parentElement) {
    if (el.matches(NO_SWIPE)) return true;
    const st = getComputedStyle(el);
    if ((st.overflowX === 'auto' || st.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1) return true;
    if (st.touchAction && /none|pan-y/.test(st.touchAction)) return true; // has its own sideways gesture
  }
  return false;
}

// Should a released swipe change screen? dx: px moved, v: px/ms at release, width: screen width.
export const swipeCommits = (dx, v, width) => Math.abs(dx) > width * 0.28 || (Math.abs(v) > 0.45 && Math.abs(dx) > 36 && Math.sign(v) === Math.sign(dx));

// mainRef: the element that receives the touches. contentRef: the element that moves with the finger.
// tabs: the bottom-bar destinations in order. onCommit(to, dx): navigate (dx: where the finger left the screen).
export function useTabSwipe({ mainRef, contentRef, tabs, pathname, onCommit, enabled = true }) {
  const live = useRef({ tabs, pathname, onCommit });
  live.current = { tabs, pathname, onCommit };

  useEffect(() => {
    const main = mainRef.current;
    if (!enabled || !main || typeof window === 'undefined') return undefined;
    const phone = window.matchMedia?.('(max-width: 800px)');
    let g = null; // the gesture in progress
    let suppressClickUntil = 0;

    // while the finger drags, the screen is its own layer (only moved, never repainted); dropped as soon as it rests
    const setX = (x) => { const el = contentRef.current; if (!el) return; el.style.transform = x ? `translate3d(${x}px, 0, 0)` : ''; el.style.willChange = x ? 'transform' : ''; };
    const springBack = (from) => {
      const el = contentRef.current; setX(0);
      if (el?.animate && from) el.animate([{ transform: `translate3d(${from}px, 0, 0)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    };

    const onStart = (e) => {
      g = null;
      if (!phone?.matches || e.touches.length !== 1) return;
      const { tabs: list, pathname: path } = live.current;
      const i = list.findIndex((t) => t.to === path);
      if (i < 0 || list.length < 2) return;
      const t = e.touches[0];
      if (t.clientX < EDGE || t.clientX > window.innerWidth - EDGE) return;
      if (swipeBlocked(e.target, main)) return;
      g = { i, x0: t.clientX, y0: t.clientY, lock: null, dx: 0, eff: 0, trail: [{ x: t.clientX, t: e.timeStamp }] };
    };

    const onMove = (e) => {
      if (!g) return;
      if (e.touches.length !== 1) { if (g.lock === 'h') springBack(g.eff); g = null; return; }
      const t = e.touches[0]; const dx = t.clientX - g.x0; const dy = t.clientY - g.y0;
      if (!g.lock) {
        if (Math.hypot(dx, dy) < SLOP) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.2) g.lock = 'h'; else { g = null; return; }
      }
      if (e.cancelable) e.preventDefault(); // the page does not scroll while the screen follows the finger
      const target = live.current.tabs[g.i + (dx > 0 ? 1 : -1)];
      g.dx = dx; g.eff = target ? dx : dx * 0.22; // no destination that way: a short rubber-band pull
      g.trail.push({ x: t.clientX, t: e.timeStamp }); if (g.trail.length > 6) g.trail.shift();
      setX(g.eff);
    };

    const onEnd = (e) => {
      const cur = g; g = null;
      if (!cur || cur.lock !== 'h') return;
      suppressClickUntil = e.timeStamp + 400;
      const a = cur.trail[0]; const b = cur.trail[cur.trail.length - 1];
      const v = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
      const target = live.current.tabs[cur.i + (cur.dx > 0 ? 1 : -1)];
      if (target && swipeCommits(cur.dx, v, window.innerWidth)) live.current.onCommit(target.to, cur.eff);
      else springBack(cur.eff);
    };
    const onCancel = () => { if (g?.lock === 'h') springBack(g.eff); g = null; };
    // a swipe that ended over a link must not also open it
    const onClick = (e) => { if (e.timeStamp < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); } };

    main.addEventListener('touchstart', onStart, { passive: true });
    main.addEventListener('touchmove', onMove, { passive: false });
    main.addEventListener('touchend', onEnd, { passive: true });
    main.addEventListener('touchcancel', onCancel, { passive: true });
    main.addEventListener('click', onClick, true);
    return () => {
      main.removeEventListener('touchstart', onStart);
      main.removeEventListener('touchmove', onMove);
      main.removeEventListener('touchend', onEnd);
      main.removeEventListener('touchcancel', onCancel);
      main.removeEventListener('click', onClick, true);
      setX(0);
    };
  }, [mainRef, contentRef, enabled]);
}

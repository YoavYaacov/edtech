import { useCallback, useEffect, useRef } from 'react';
import { reducedMotion } from '../lib/pageTransitions';

// Bottom-bar destinations as phone screens side by side (phone only, ✅ Yoav 23.12).
//  * Finger: on a destination's main screen a sideways drag moves the screen 1:1 with the finger, and the neighbouring
//    destination comes in from the side at the same time (its header, at once). Let go and the move continues at the
//    speed of the hand: a fast flick finishes fast, a slow push finishes slowly; not far enough (or flicked back) and
//    the screen springs back the same way.
//  * Tap on a bottom-bar item: the same slide, at a calm pace.
// Everything moves by transform on two layers, one style write per animation frame, nothing re-rendered while the
// finger moves; the release runs on the compositor (Web Animations). The new screen is rendered only once the slide has
// ended, so nothing competes with the motion. RTL: the bar runs right-to-left, so the next destination lies to the left:
// dragging to the right brings it.
// Never starts on things that use sideways movement themselves: fields and editors (incl. the math editor), sliders,
// sortable drag handles, videos and frames, anything that scrolls sideways, open dialogs, or the screen edges (where
// Android's own back gesture lives). A vertical scroll stays a scroll.

const NO_SWIPE = [
  'input', 'textarea', 'select', '[contenteditable=""]', '[contenteditable="true"]', 'math-field', '.cm-editor',
  'iframe', 'video', 'audio', 'canvas', '[draggable="true"]', '[data-no-swipe]', '[role="slider"]',
].join(',');
const EDGE = 18; // px at each screen edge left to the system's back gesture
const SLOP = 8; // px before deciding between a sideways swipe and a scroll
const EASE = 'cubic-bezier(0.25, 0.8, 0.25, 1)'; // decelerating: starts at the hand's speed, lands softly
const TAP_MS = 320;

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
export const swipeCommits = (dx, v, width) => Math.abs(dx) > width * 0.35 || (Math.abs(v) > 0.3 && Math.abs(dx) > 24 && Math.sign(v) === Math.sign(dx));

// How long the rest of the move takes: as fast as the hand was moving (never faster than 120ms), at most 380ms.
export const settleMs = (distance, v) => Math.round(Math.min(380, Math.max(120, distance / Math.max(Math.abs(v), distance / 380 || 1))));

// mainRef: receives the touches. contentRef: the current screen. ghostRef: the incoming screen's layer.
// items: all menu destinations in order; tabs: those in the bottom bar.
// showGhost(item | null): put the incoming destination's header on the ghost layer (null: hide it).
// arrive(to): the slide has ended on `to` — navigate there (without another animation).
export function useTabPager({ mainRef, contentRef, ghostRef, items, tabs, pathname, showGhost, arrive }) {
  const live = useRef(null);
  live.current = { items, tabs, pathname, showGhost, arrive };
  const busy = useRef(null); // { anims, to } while a release / tap slide runs

  const width = () => window.innerWidth || 400;
  const layers = () => [contentRef.current, ghostRef.current];
  const write = (dx, side) => {
    const [c, g] = layers(); const w = width();
    if (c) { c.style.transform = dx ? `translate3d(${dx}px, 0, 0)` : ''; c.style.willChange = 'transform'; }
    if (g) g.style.transform = `translate3d(${dx + side * w}px, 0, 0)`;
  };
  // the ghost sits between the top bar and the bottom bar
  const fitGhost = () => {
    const g = ghostRef.current; if (!g) return;
    const top = document.querySelector('[data-vt-part="topbar"]')?.getBoundingClientRect().bottom ?? 0;
    const bar = document.querySelector('[data-vt-part="tabbar"]')?.getBoundingClientRect().top ?? window.innerHeight;
    g.style.top = `${Math.max(0, top)}px`; g.style.height = `${Math.max(0, bar - Math.max(0, top))}px`;
  };
  const reset = useCallback(() => {
    const [c, g] = [contentRef.current, ghostRef.current];
    busy.current?.anims.forEach((a) => a.cancel()); busy.current = null;
    if (c) { c.style.transform = ''; c.style.willChange = ''; }
    if (g) g.style.transform = '';
    live.current.showGhost(null);
  }, [contentRef, ghostRef]);

  // finish a move: from dx to the end (commit) or back to 0, at the given speed
  const settle = (dx, side, v, commit, to) => {
    const [c, g] = layers(); const w = width();
    const end = commit ? -side * w : 0;
    const ms = reducedMotion() ? 0 : settleMs(Math.abs(end - dx), v);
    const frames = (from, toX) => [{ transform: `translate3d(${from}px, 0, 0)` }, { transform: `translate3d(${toX}px, 0, 0)` }];
    const opts = { duration: ms, easing: EASE, fill: 'forwards' };
    const anims = [];
    if (c?.animate) anims.push(c.animate(frames(dx, end), opts));
    if (g?.animate) anims.push(g.animate(frames(dx + side * w, end + side * w), opts));
    const done = () => {
      if (busy.current?.anims !== anims) return;
      if (commit) live.current.arrive(to); else reset();
    };
    busy.current = { anims, to };
    if (!anims.length || ms === 0) { done(); return; }
    anims[0].onfinish = done;
  };

  // a tap on a bottom-bar item: the same slide, calmly. Returns false when it does not apply (the caller navigates).
  const go = useCallback((to) => {
    const { items: all, pathname: path } = live.current;
    const phone = window.matchMedia?.('(max-width: 800px)').matches;
    if (!phone || reducedMotion()) return false;
    const from = all.findIndex((i) => (i.end ? path === i.to : path === i.to || path.startsWith(`${i.to}/`)));
    const target = all.findIndex((i) => i.to === to);
    if (target < 0 || from < 0 || target === from) return false;
    if (busy.current) reset();
    const side = target > from ? -1 : 1; // a later item lies to the left: the screen moves right
    live.current.showGhost(all[target]); fitGhost();
    write(0, side);
    const [c, g] = layers(); const w = width();
    const end = -side * w;
    const opts = { duration: TAP_MS, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' };
    const anims = [];
    if (c?.animate) anims.push(c.animate([{ transform: 'none' }, { transform: `translate3d(${end}px, 0, 0)` }], opts));
    if (g?.animate) anims.push(g.animate([{ transform: `translate3d(${side * w}px, 0, 0)` }, { transform: 'none' }], opts));
    busy.current = { anims, to };
    if (!anims.length) { live.current.arrive(to); return true; }
    anims[0].onfinish = () => { if (busy.current?.anims === anims) live.current.arrive(to); };
    return true;
  }, [reset]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const main = mainRef.current;
    if (!main || typeof window === 'undefined') return undefined;
    const phone = window.matchMedia?.('(max-width: 800px)');
    let gst = null; let raf = 0; let suppressClickUntil = 0;

    const frame = () => { raf = 0; if (gst?.lock === 'h') write(gst.eff, gst.side); };
    const onStart = (e) => {
      gst = null;
      if (!phone?.matches || e.touches.length !== 1 || busy.current) return;
      const { tabs: list, pathname: path } = live.current;
      const i = list.findIndex((t) => t.to === path);
      if (i < 0 || list.length < 2) return;
      const t = e.touches[0];
      if (t.clientX < EDGE || t.clientX > window.innerWidth - EDGE) return;
      if (swipeBlocked(e.target, main)) return;
      gst = { i, x0: t.clientX, y0: t.clientY, lock: null, dx: 0, eff: 0, side: 0, target: null, trail: [{ x: t.clientX, t: e.timeStamp }] };
    };
    const onMove = (e) => {
      if (!gst) return;
      if (e.touches.length !== 1) { if (gst.lock === 'h') settle(gst.eff, gst.side, 0, false); gst = null; return; }
      const t = e.touches[0]; const dx = t.clientX - gst.x0; const dy = t.clientY - gst.y0;
      if (!gst.lock) {
        if (Math.hypot(dx, dy) < SLOP) return;
        if (Math.abs(dx) > Math.abs(dy)) { gst.lock = 'h'; fitGhost(); } else { gst = null; return; }
      }
      if (e.cancelable) e.preventDefault(); // the page does not scroll while the screen follows the finger
      const side = dx > 0 ? -1 : 1;
      const target = live.current.tabs[gst.i + (dx > 0 ? 1 : -1)] ?? null;
      if (target !== gst.target) { gst.target = target; live.current.showGhost(target); }
      gst.side = side; gst.dx = dx; gst.eff = target ? dx : dx * 0.22; // nothing that way: a short rubber-band pull
      gst.trail.push({ x: t.clientX, t: e.timeStamp });
      while (gst.trail.length > 2 && e.timeStamp - gst.trail[0].t > 90) gst.trail.shift(); // the last ~90ms set the speed
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const onEnd = (e) => {
      const cur = gst; gst = null;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (!cur || cur.lock !== 'h') return;
      suppressClickUntil = e.timeStamp + 400;
      const a = cur.trail[0]; const b = cur.trail[cur.trail.length - 1];
      const v = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
      const commit = Boolean(cur.target) && swipeCommits(cur.dx, v, width());
      write(cur.eff, cur.side);
      settle(cur.eff, cur.side, v, commit, cur.target?.to);
    };
    const onCancel = () => { if (gst?.lock === 'h') settle(gst.eff, gst.side, 0, false); gst = null; };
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
      if (raf) cancelAnimationFrame(raf);
    };
  }, [mainRef]); // eslint-disable-line react-hooks/exhaustive-deps

  return { go, reset, isBusy: () => Boolean(busy.current) };
}

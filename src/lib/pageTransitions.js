// Animated screen changes (✅ Yoav 23.12: "transitions between pages like smartphone screens, a card that grows to the
// whole screen"). Every navigation of the app goes through the animated router (AnimatedRouter.jsx), which asks this
// module for a PLAN (which kind of animation fits) and then runs it:
//   * tab-l / tab-r  — another bottom-bar destination: the whole screen slides sideways, like phone home screens
//                      (r: the content moves to the right, i.e. the next destination in RTL order comes in from the left);
//   * fwd / back     — deeper into the same area / back out of it: the new screen slides over the old one (push / pop);
//   * morph-open / morph-close — a class-page card opens into its own screen: the card itself grows to fill the screen,
//                      and shrinks back into its place on the way back (Android back included);
//   * fade           — anything else inside an area.
// Where the browser has View Transitions (Chrome / Android, Safari 18+), both screens are animated together from
// snapshots (transform / opacity only, so it stays smooth). Elsewhere a short entry animation of the new screen runs
// instead (AppShell). Reduced motion (system setting or the app's display setting) turns all of it off.
// Nothing here can block a navigation: the screen change itself always happens, even if an animation is skipped.

const SKIP = /^\/(teacher|student)\/chat(\/|$)/; // the chat has its own full-screen slides
let areas = []; // [{ to, end }] in menu order: which area a path belongs to and the order of the bottom-bar destinations
let swipe = null; // { dx, reset } from a finger swipe that is about to navigate
let fallback = null; // the last plan, for browsers without View Transitions (read once by AppShell)
let running = null; // token of the running view transition
let committing = false; // true while the new screen is rendered inside a view transition
const opened = new Set(); // screens that were opened from a card (their way back shrinks into the card)

if (typeof window !== 'undefined') { const v = new URLSearchParams(window.location.search).get('vtpause'); if (v && /-git-/.test(window.location.hostname)) sessionStorage.setItem('hevanti.vtpause', v); }

export function registerAreas(items) { areas = (items ?? []).map((i) => ({ to: i.to, end: Boolean(i.end) })); }

// A finger swipe that is about to navigate: the old screen continues from where the finger left it (dx px), and
// `reset` clears the finger's offset on the live screen once the snapshot of it has been taken.
export function setSwipeOffset(dx, reset) { swipe = { dx, reset }; }

export function reducedMotion() {
  if (typeof window === 'undefined') return true;
  return document.documentElement.dataset.motion === 'reduce' || Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}
export const supportsViewTransitions = () => typeof document !== 'undefined' && typeof document.startViewTransition === 'function';
export const isCommittingTransition = () => committing;
export function takeFallbackPlan() { const p = fallback; fallback = null; return p; }

const segs = (p) => p.split('/').filter(Boolean);
const under = (child, parent) => child.startsWith(`${parent}/`);

// Index of the menu area a path belongs to (the longest matching item), or -1.
export function areaIndex(pathname) {
  let best = -1; let len = -1;
  areas.forEach((a, i) => {
    const hit = a.end ? pathname === a.to : (pathname === a.to || under(pathname, a.to));
    if (hit && a.to.length > len) { best = i; len = a.to.length; }
  });
  return best;
}

const cssEscape = (s) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&'));
const morphTarget = (key) => (typeof document === 'undefined' ? null : document.querySelector(`[data-morph="${cssEscape(key)}"]`));

// Which animation fits a move from `from` to `to` (react-router locations) with `action` (PUSH / POP / REPLACE).
// null: no animation (same screen, a redirect, the chat, leaving the app area).
export function planTransition(from, to, action) {
  if (!from || !to) return null;
  const a = from.pathname; const b = to.pathname;
  if (a === b || action === 'REPLACE') return null;
  const role = segs(a)[0];
  if (!['teacher', 'student'].includes(role) || segs(b)[0] !== role) return null;
  if (SKIP.test(a) || SKIP.test(b)) return null;

  // a class-page card <-> its own screen: the card grows into the screen / the screen shrinks back into the card
  // (closing only a screen that was opened from its card: other "one level up" moves keep the back slide)
  if (under(b, a) && segs(b).length === segs(a).length + 1 && morphTarget(segs(b).at(-1))) { opened.add(b); return { type: 'morph-open', key: segs(b).at(-1) }; }
  if (under(a, b) && segs(a).length === segs(b).length + 1 && opened.has(a)) return { type: 'morph-close', key: segs(a).at(-1) };

  // another menu destination: a sideways slide in menu order (RTL: a later item lies to the left, so the content moves right)
  const fromArea = areaIndex(a); const toItem = areas.findIndex((x) => x.to === b);
  if (toItem >= 0 && fromArea >= 0 && toItem !== fromArea) return { type: 'tab', dir: toItem > fromArea ? 'r' : 'l' };

  if (action === 'POP') return { type: 'back' };
  if (under(b, a)) return { type: 'fwd' };
  if (under(a, b)) return { type: 'back' };
  const toArea = areaIndex(b);
  if (toArea !== fromArea) return { type: 'fwd' };
  const da = segs(a).length; const db = segs(b).length;
  return { type: db > da ? 'fwd' : db < da ? 'back' : 'fade' };
}

const owner = new WeakMap(); // element -> token that named it (so a finished transition never clears a newer one's name)
function nameEl(el, name, token) { if (!el) return; el.style.viewTransitionName = name; owner.set(el, token); }
function unnameEl(el, token) { if (el && owner.get(el) === token) { el.style.viewTransitionName = ''; owner.delete(el); } }

// Runs `update` (which renders the new screen synchronously) inside the animation that `plan` describes.
export function runPageTransition(plan, update) {
  const sw = swipe; swipe = null;
  const clearFinger = () => { try { sw?.reset?.(); } catch { /* ignore */ } };
  if (!plan || reducedMotion() || !supportsViewTransitions() || document.visibilityState === 'hidden') {
    fallback = plan && !reducedMotion() ? { ...plan, dx: sw?.dx ?? 0 } : null;
    clearFinger(); update(); return;
  }
  const root = document.documentElement;
  const token = {}; running = token;
  const named = [];
  const main = () => document.querySelector('[data-scroll-root]');
  root.dataset.vt = plan.dir ? `${plan.type}-${plan.dir}` : plan.type;
  root.style.setProperty('--vt-dx', `${Math.round(sw?.dx ?? 0)}px`);
  if (plan.type === 'morph-open') { const el = morphTarget(plan.key); nameEl(el, 'vt-morph', token); named.push(el); }
  if (plan.type === 'morph-close') { const el = main(); nameEl(el, 'vt-morph', token); named.push(el); }

  const done = () => {
    named.forEach((el) => unnameEl(el, token));
    if (running === token) { running = null; delete root.dataset.vt; root.style.removeProperty('--vt-dx'); }
  };
  let vt;
  try {
    vt = document.startViewTransition(() => {
      // the old screen is captured: from here on the live page shows the new one
      named.forEach((el) => unnameEl(el, token)); named.length = 0;
      clearFinger();
      committing = true;
      try { update(); } finally { committing = false; }
      if (plan.type === 'morph-open') { const el = main(); nameEl(el, 'vt-morph', token); named.push(el); }
      if (plan.type === 'morph-close') { const el = morphTarget(plan.key); nameEl(el, 'vt-morph', token); named.push(el); }
    });
  } catch {
    done(); clearFinger(); update(); return;
  }
  // TEMP (removed before merge): ?vtpause=0.4 on a demo preview freezes every animation at 40%, to check a frame
  const pause = Number(sessionStorage.getItem('hevanti.vtpause') || 0);
  if (pause > 0) vt.ready?.then(() => document.getAnimations?.().forEach((x) => { if (String(x.effect?.pseudoElement ?? '').startsWith('::view-transition')) { const t = x.effect.getComputedTiming(); x.pause(); x.currentTime = (t.delay || 0) + t.duration * pause; } }));
  vt.ready?.catch(() => {});
  vt.updateCallbackDone?.catch(() => {});
  (vt.finished ?? Promise.resolve()).catch(() => {}).finally(done);
}

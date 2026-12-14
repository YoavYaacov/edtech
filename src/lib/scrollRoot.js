// The page's scroll container. On desktop the app shell's main area scrolls on its own (the sidebar stays put and the
// scrollbar runs along the content's edge, next to the menu); on mobile, and on screens without the shell (login),
// the window scrolls. Everything that reads or sets "the page's scroll position" goes through here.
const SELECTOR = '[data-scroll-root]';

export function getScrollRoot() {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector(SELECTOR);
  if (!el) return null;
  const o = getComputedStyle(el).overflowY;
  return o === 'auto' || o === 'scroll' ? el : null;
}

export function getScrollY() {
  const el = getScrollRoot();
  return el ? el.scrollTop : window.scrollY;
}

export function scrollToY(top, behavior) {
  const el = getScrollRoot();
  if (el) { if (el.scrollTo) el.scrollTo(behavior ? { top, behavior } : { top }); else el.scrollTop = top; return; }
  if (behavior) window.scrollTo({ top, behavior }); else window.scrollTo(0, top);
}

// Calls fn on scrolls of the window or of the scroll root (captured at the document, so it works whichever is active).
export function onPageScroll(fn) {
  const handler = (e) => {
    const t = e.target;
    // the window itself (no nodeType), the document (9), the root element, or the shell's scroll root
    if (!t || !t.nodeType || t.nodeType === 9 || t === document.documentElement || (t.matches && t.matches(SELECTOR))) fn();
  };
  window.addEventListener('scroll', handler, { passive: true, capture: true });
  return () => window.removeEventListener('scroll', handler, { capture: true });
}

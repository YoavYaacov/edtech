import { useLayoutEffect } from 'react';

// Phone: the chat covers exactly the part of the screen that is visible (the visual viewport). When the keyboard
// opens, the browser would otherwise slide the whole screen up to show the writing box, and the header (who you are
// writing to) would leave the screen. Instead the chat gets shorter: the header stays on top, the writing box sits on
// the keyboard, and the keyboard covers the bottom of the messages.
// Sets on the element: --vv-h (visible height), --vv-top (how far the visible part is scrolled down) and
// data-keyboard while the keyboard is up. Only while `query` matches; elsewhere it clears them.
export const KEYBOARD_MIN = 120; // px the visible part must lose before it counts as a keyboard

export function useFitVisibleScreen(ref, query) {
  useLayoutEffect(() => {
    const el = ref.current; const vv = window.visualViewport;
    if (!el || !vv) return undefined;
    const media = window.matchMedia?.(query);
    let frame = 0;
    const apply = () => {
      if (!media?.matches) {
        el.style.removeProperty('--vv-h'); el.style.removeProperty('--vv-top'); delete el.dataset.keyboard;
        return;
      }
      el.style.setProperty('--vv-h', `${Math.round(vv.height)}px`);
      el.style.setProperty('--vv-top', `${Math.round(vv.offsetTop)}px`);
      if (window.innerHeight - vv.height > KEYBOARD_MIN) el.dataset.keyboard = ''; else delete el.dataset.keyboard;
      // some browsers still scroll the page to the box; the chat covers the screen, so put it back
      if (window.scrollY) window.scrollTo(0, 0);
    };
    const fit = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(apply); };
    apply();
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); media?.addEventListener?.('change', fit);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); media?.removeEventListener?.('change', fit);
      el.style.removeProperty('--vv-h'); el.style.removeProperty('--vv-top'); delete el.dataset.keyboard;
    };
  }, [ref, query]);
}

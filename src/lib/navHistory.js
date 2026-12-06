import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

// Remembers, per browser-history entry (history.state.idx), which SCREEN it was and how far it was scrolled, so that the
// back arrow can return to the screen the user really came from (BackLink) and the page comes back where it was.
// A "screen" is the pathname (plus ?view=1 for the class page's student-view); search/filter/tab/step params are state
// OF a screen, not a screen. Stored in sessionStorage: per tab, gone when the tab closes, nothing is sent anywhere.
const KEY = 'hevanti.nav.v1';
const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
const write = (m) => { try { sessionStorage.setItem(KEY, JSON.stringify(m)); } catch { /* storage blocked: back falls back to the parent */ } };

export const screenKey = (loc) => loc.pathname + (new URLSearchParams(loc.search).get('view') === '1' ? '?view=1' : '');
export const historyIdx = () => (typeof window !== 'undefined' && Number.isInteger(window.history.state?.idx) ? window.history.state.idx : 0);

const NEVER = new Set(['/', '/login', '/set-password']);
// How many history steps back is the nearest earlier DIFFERENT screen in the same area (/teacher or /student) as `parent`?
// Returns 0 when it is unknown (direct entry, reload in a new tab, storage blocked) → the caller uses the parent screen.
export function stepsToPrevScreen(currentKey, parentPath) {
  const log = read(); const idx = historyIdx(); const area = String(parentPath).split('/')[1];
  for (let j = idx - 1; j >= 0; j -= 1) {
    const e = log[j];
    if (!e) return 0;
    // Same screen, or another VIEW of the same page (lesson preview ↔ lesson settings): not "where I came from".
    if (e.key.split('?')[0] === currentKey.split('?')[0]) continue;
    // A screen drilled into FROM here (settings, review, ...) is not where the user came from: skip it.
    if (e.key.startsWith(`${currentKey.split('?')[0]}/`)) continue;
    if (NEVER.has(e.key.split('?')[0])) return 0;
    return e.key.split('/')[1] === area ? idx - j : 0;
  }
  return 0;
}

export function useNavHistory() {
  const loc = useLocation(); const type = useNavigationType();
  const idxRef = useRef(historyIdx());
  const key = screenKey(loc);

  useLayoutEffect(() => {
    const idx = historyIdx(); idxRef.current = idx;
    const log = read();
    // A new PUSH at idx n makes every remembered entry above n unreachable.
    if (type === 'PUSH') Object.keys(log).forEach((k) => { if (Number(k) > idx) delete log[k]; });
    const prev = log[idx];
    log[idx] = { key, y: type === 'POP' && prev?.key === key ? prev.y : 0 };
    write(log);
    if (type === 'POP') { restore(log[idx].y); } else if (!prev || prev.key !== key || type === 'PUSH') { window.scrollTo(0, 0); }
  }, [key, type, loc.key]);

  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    let raf = 0;
    const save = () => { raf = 0; const log = read(); const e = log[idxRef.current]; if (e) { e.y = Math.round(window.scrollY); write(log); } };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(save); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);
}

// Content loads asynchronously, so the page may not be tall enough yet: retry for a short while, stop when the user scrolls.
function restore(y) {
  if (!y) { window.scrollTo(0, 0); return; }
  let tries = 0; let stop = false;
  const cancel = () => { stop = true; };
  window.addEventListener('wheel', cancel, { once: true, passive: true }); window.addEventListener('touchstart', cancel, { once: true, passive: true });
  const step = () => {
    if (stop) return;
    window.scrollTo(0, y); tries += 1;
    if (Math.abs(window.scrollY - y) > 2 && tries < 30) setTimeout(step, 50);
  };
  step();
}

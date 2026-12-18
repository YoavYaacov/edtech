import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

// Keeps an open app on the newest version.
// An installed app on a phone is usually resumed from memory, not reloaded, so it can keep running code from days ago
// (e.g. lessons without one-screen steps or the Rubik font, long after those fixes went live). Each build writes its id to
// /version.json; when the server's id differs from the running one, the app reloads at a safe moment:
//  - when it comes back to the screen (the user was away; open text is saved on hide and the browser still asks before
//    leaving unsaved text), or
//  - on the next move to another page, if the new version was noticed while the app was in use.
// No banner, nothing to tap. A failed load of a page's code (old file names after a release) also reloads once.

/* global __APP_BUILD__ */
export const CURRENT_BUILD = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : null;
const CHECK_EVERY_MS = 10 * 60 * 1000;
const GUARD_KEY = 'hv-reloaded-for';
let staleBuild = null; // a newer build noticed while the app was in use

export async function fetchLatestBuild(fetchImpl = globalThis.fetch) {
  try {
    const r = await fetchImpl(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j?.build === 'string' && j.build ? j.build : null;
  } catch {
    return null;
  }
}

// A newer build is live, and we have not already reloaded for it in this tab (no reload loops).
export function shouldReload(latest, current = CURRENT_BUILD, storage = globalThis.sessionStorage) {
  if (!latest || !current || latest === current) return false;
  try { if (storage?.getItem(GUARD_KEY) === latest) return false; } catch { /* storage blocked: still safe, one reload */ }
  return true;
}

export function reloadFor(latest, storage = globalThis.sessionStorage, reload = () => window.location.reload()) {
  try { storage?.setItem(GUARD_KEY, latest); } catch { /* ignore */ }
  reload();
}

export function useAppUpdate() {
  const location = useLocation();

  useEffect(() => {
    if (!CURRENT_BUILD) return undefined;
    let hiddenAt = null;
    const check = async () => {
      const latest = await fetchLatestBuild();
      if (shouldReload(latest)) staleBuild = latest;
      return staleBuild;
    };
    const onVisibility = async () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (hiddenAt === null) return;
      hiddenAt = null;
      const latest = await check();
      if (latest && document.visibilityState === 'visible') reloadFor(latest);
    };
    // page restored from the browser's back/forward memory: same as coming back to the screen
    const onPageShow = async (e) => {
      if (!e.persisted) return;
      const latest = await check();
      if (latest) reloadFor(latest);
    };
    const onPreloadError = (e) => {
      const key = `chunk:${CURRENT_BUILD}`;
      if (!shouldReload(key, `${CURRENT_BUILD}:running`)) return;
      e.preventDefault?.();
      reloadFor(key);
    };
    const timer = setInterval(() => { if (document.visibilityState === 'visible') check(); }, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('vite:preloadError', onPreloadError);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('vite:preloadError', onPreloadError);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  // A new version noticed while in use: load it with the next page instead of the old code.
  useEffect(() => {
    if (staleBuild && shouldReload(staleBuild)) reloadFor(staleBuild);
  }, [location.pathname]);
}

export function AppUpdate() { useAppUpdate(); return null; }

// Demo mode: an in-memory fake backend with made-up data, for trying the UI without touching real data.
// It can only turn on (a) on a Vercel PREVIEW host (…-git-…vercel.app) or localhost, and (b) when asked for with ?demo=1.
// On the production domain this always returns false, so production users can never see or enter it.
const KEY = 'hevanti.demo';
export const DEMO_USER_ID = '11111111-1111-1111-1111-111111111111';

export function demoAllowedHost(host = typeof location !== 'undefined' ? location.hostname : '') {
  return /^localhost$|^127\.0\.0\.1$/.test(host) || (/\.vercel\.app$/.test(host) && /-git-/.test(host));
}

export function isDemoActive() {
  if (typeof window === 'undefined' || !demoAllowedHost()) return false;
  try {
    const p = new URLSearchParams(window.location.search).get('demo');
    if (p === '1') window.localStorage.setItem(KEY, '1');
    if (p === '0') window.localStorage.removeItem(KEY);
    return window.localStorage.getItem(KEY) === '1';
  } catch { return false; }
}

export function exitDemo() {
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  window.location.assign('/');
}

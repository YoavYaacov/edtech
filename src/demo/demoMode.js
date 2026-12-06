// Demo mode: an in-memory fake backend with made-up data, for trying the UI without touching real data.
// It can only turn on (a) on a Vercel PREVIEW host (…-git-…vercel.app) or localhost, and (b) when asked for with ?demo=1.
// On the production domain this always returns false, so production users can never see or enter it.
const KEY = 'hevanti.demo';
const AS_KEY = 'hevanti.demo.as';
export const DEMO_USER_ID = '11111111-1111-1111-1111-111111111111';
export const DEMO_STUDENT_ID = 's1'; // a made-up student (class יא׳ 1 in math, enrolled in computer science with no class)

export function demoAllowedHost(host = typeof location !== 'undefined' ? location.hostname : '') {
  return /^localhost$|^127\.0\.0\.1$/.test(host) || (/\.vercel\.app$/.test(host) && /-git-/.test(host));
}

export function isDemoActive() {
  if (typeof window === 'undefined' || !demoAllowedHost()) return false;
  try {
    const p = new URLSearchParams(window.location.search).get('demo');
    if (p === '1' || p === 'teacher') { window.localStorage.setItem(KEY, '1'); window.localStorage.setItem(AS_KEY, 'teacher'); }
    if (p === 'student') { window.localStorage.setItem(KEY, '1'); window.localStorage.setItem(AS_KEY, 'student'); }
    if (p === '0') { window.localStorage.removeItem(KEY); window.localStorage.removeItem(AS_KEY); }
    return window.localStorage.getItem(KEY) === '1';
  } catch { return false; }
}

// who the demo is played as; changing it needs a reload (the client is created once)
export function demoPersona() {
  try { return window.localStorage.getItem(AS_KEY) === 'student' ? 'student' : 'teacher'; } catch { return 'teacher'; }
}
export const demoUserId = () => (demoPersona() === 'student' ? DEMO_STUDENT_ID : DEMO_USER_ID);
export function switchDemoPersona() {
  window.location.assign(`/?demo=${demoPersona() === 'student' ? 'teacher' : 'student'}`);
}

export function exitDemo() {
  try { window.localStorage.removeItem(KEY); window.localStorage.removeItem(AS_KEY); } catch { /* ignore */ }
  window.location.assign('/');
}

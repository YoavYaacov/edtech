// Display & accessibility preferences. Stored on THIS device only (localStorage, no server) and applied as
// attributes on <html>; tokens.css does the rest. index.html runs the same logic inline before first paint.
const KEY = 'hevanti.display.v1';

export const DEFAULT_PREFS = Object.freeze({
  theme: 'device',        // 'device' | 'light' | 'dark'
  font: 1,                // 1..4
  contrast: false,        // high contrast
  soft: false,            // softened display
  reading: true,          // relaxed reading spacing (on by default)
  motion: false,          // reduce motion
});

export function sanitizePrefs(raw) {
  const p = { ...DEFAULT_PREFS };
  if (!raw || typeof raw !== 'object') return p;
  if (['device', 'light', 'dark'].includes(raw.theme)) p.theme = raw.theme;
  const f = Number(raw.font);
  if ([1, 2, 3, 4].includes(f)) p.font = f;
  for (const k of ['contrast', 'soft', 'reading', 'motion']) if (typeof raw[k] === 'boolean') p[k] = raw[k];
  return p;
}

export function loadPrefs() {
  try { return sanitizePrefs(JSON.parse(localStorage.getItem(KEY))); } catch { return { ...DEFAULT_PREFS }; }
}

export function savePrefs(prefs) {
  try {
    if (JSON.stringify(prefs) === JSON.stringify(DEFAULT_PREFS)) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch { /* storage unavailable: preferences just last for this page view */ }
}

const prefersDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

export function resolveTheme(prefs) {
  return prefs.theme === 'device' ? (prefersDark() ? 'dark' : 'light') : prefs.theme;
}

export function applyPrefs(prefs, root = document.documentElement) {
  root.dataset.theme = resolveTheme(prefs);
  root.dataset.font = String(prefs.font);
  const set = (name, on, value) => { if (on) root.setAttribute(name, value); else root.removeAttribute(name); };
  set('data-contrast', prefs.contrast, 'high');
  set('data-soft', prefs.soft, 'on');
  set('data-reading', prefs.reading, 'relaxed');
  set('data-motion', prefs.motion, 'reduce');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || '#F7F8FA');
}

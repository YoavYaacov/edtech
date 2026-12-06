import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { DEFAULT_PREFS, applyPrefs, loadPrefs, savePrefs } from './displayPrefs';

let current = loadPrefs();
const listeners = new Set();
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };

function commit(next) {
  current = next;
  savePrefs(next);
  applyPrefs(next);
  listeners.forEach((l) => l());
}

export function useDisplayPrefs() {
  const prefs = useSyncExternalStore(subscribe, () => current, () => DEFAULT_PREFS);
  // "follow device": react to the OS switching between light and dark while the app is open
  useEffect(() => {
    if (prefs.theme !== 'device' || typeof matchMedia !== 'function') return undefined;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => applyPrefs(current);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [prefs.theme]);
  const update = useCallback((patch) => commit({ ...current, ...patch }), []);
  const reset = useCallback(() => commit({ ...DEFAULT_PREFS }), []);
  return { prefs, update, reset };
}

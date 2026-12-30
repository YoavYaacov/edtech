import { useSyncExternalStore } from 'react';

// The theme actually on screen ('light' | 'dark'): the data-theme attribute that applyPrefs sets on <html>.
// Watching the attribute (not the stored preference) also catches "follow device" when the OS switches while the app is open.
const read = () => (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

function subscribe(onChange) {
  if (typeof MutationObserver !== 'function' || typeof document === 'undefined') return () => {};
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => obs.disconnect();
}

export function useResolvedTheme() {
  return useSyncExternalStore(subscribe, read, () => 'light');
}

import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, applyPrefs, loadPrefs, sanitizePrefs, savePrefs } from '../displayPrefs';

beforeEach(() => {
  localStorage.clear();
  for (const a of ['data-theme', 'data-font', 'data-contrast', 'data-soft', 'data-reading', 'data-motion']) document.documentElement.removeAttribute(a);
});

describe('displayPrefs', () => {
  it('ignores junk and keeps defaults', () => {
    expect(sanitizePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(sanitizePrefs({ theme: 'neon', font: 9, contrast: 'yes' })).toEqual(DEFAULT_PREFS);
  });
  it('round-trips through localStorage and stores nothing when everything is default', () => {
    const p = { ...DEFAULT_PREFS, theme: 'dark', font: 3, soft: true };
    savePrefs(p);
    expect(loadPrefs()).toEqual(p);
    savePrefs({ ...DEFAULT_PREFS });
    expect(localStorage.getItem('hevanti.display.v1')).toBeNull();
  });
  it('survives corrupt storage', () => {
    localStorage.setItem('hevanti.display.v1', '{not json');
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });
  it('applies every setting as an attribute on <html> and removes them on reset', () => {
    const root = document.documentElement;
    applyPrefs({ theme: 'dark', font: 4, contrast: true, soft: true, reading: true, motion: true });
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.font).toBe('4');
    expect(root.getAttribute('data-contrast')).toBe('high');
    expect(root.getAttribute('data-soft')).toBe('on');
    expect(root.getAttribute('data-reading')).toBe('relaxed');
    expect(root.getAttribute('data-motion')).toBe('reduce');
    applyPrefs({ ...DEFAULT_PREFS, theme: 'light' });
    expect(root.dataset.theme).toBe('light');
    for (const a of ['data-contrast', 'data-soft', 'data-motion']) expect(root.hasAttribute(a)).toBe(false);
    expect(root.getAttribute('data-reading')).toBe('relaxed'); // reading spacing is on by default
    applyPrefs({ ...DEFAULT_PREFS, reading: false });
    expect(root.hasAttribute('data-reading')).toBe(false);   // …and can still be switched off
  });
});

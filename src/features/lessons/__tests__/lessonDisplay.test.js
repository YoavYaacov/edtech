import { describe, expect, it } from 'vitest';
import { bridgeSource, buildSrcdoc, displayAttrs, displayMessage, DISPLAY_CSS, normalizeDisplay } from '../lessonSandbox';

const OPT_IN = '<!DOCTYPE html><html lang="he"><head><meta name="hevanti-display" content="1"><style>body{color:red}</style></head><body>x</body></html>';
const OLD = '<!DOCTYPE html><html lang="he"><head><style>body{color:#222;background:#fff}</style></head><body>x</body></html>';
const dark = { theme: 'dark', font: 3, contrast: true, soft: false, reading: true, motion: true };
const init = (display) => ({ token: 't', progress: null, vh: 600, display });

describe('lesson display settings', () => {
  it('a lesson that opts in gets the tokens and the settings as attributes from the first paint', () => {
    const out = buildSrcdoc(OPT_IN, init(dark));
    expect(out).toContain('<style id="hv-display">');
    expect(out).toMatch(/<html[^>]*data-hv-theme="dark"/);
    expect(out).toContain('data-hv-font="3"');
    expect(out).toContain('data-hv-contrast="high"');
    expect(out).toContain('data-hv-reading="relaxed"');
    expect(out).toContain('data-hv-motion="reduce"');
    expect(out).toContain('lang="he"');
    expect(out).toContain('--hv-c1:#0072b2');           // chart palette is the same in every mode
  });
  it('a lesson that does NOT opt in is left exactly as authored: no tokens, no attributes', () => {
    const out = buildSrcdoc(OLD, init(dark));
    expect(out).not.toContain('<style id="hv-display">');
    expect(out).not.toMatch(/<html[^>]*data-hv-/);
    expect(out).toContain('body{color:#222;background:#fff}');
  });
  it('normalizes untrusted values', () => {
    expect(normalizeDisplay({ theme: 'x', font: 99, contrast: 'yes' })).toEqual({ theme: 'light', font: 1, contrast: false, soft: false, reading: false, motion: false });
    expect(displayAttrs(null)).toEqual({ 'data-hv-theme': 'light', 'data-hv-font': '1' });
    expect(displayMessage('tok', dark)).toEqual({ hevanti: 1, token: 'tok', type: 'display', value: normalizeDisplay(dark) });
  });
  it('base CSS keeps figures on a light surface and lets the lesson override body colors (low specificity)', () => {
    expect(DISPLAY_CSS).toContain('--hv-figure-bg:#fff');
    expect(DISPLAY_CSS).toContain(':where(body)');
  });
  it('the bridge applies a display message only for the right token and window, and exposes Hevanti.display', () => {
    const root = document.documentElement;
    delete window.Hevanti;
    // eslint-disable-next-line no-new-func
    new Function(bridgeSource({ token: 'tok', progress: null, vh: 500, display: normalizeDisplay({}) }))();
    expect(root.getAttribute('data-hv-theme')).toBe('light');
    const seen = [];
    window.Hevanti.display.onChange((d) => seen.push(d.theme));
    const send = (data, source = window.parent) => window.dispatchEvent(new MessageEvent('message', { data, source }));
    send({ hevanti: 1, token: 'wrong', type: 'display', value: { theme: 'dark' } });
    expect(root.getAttribute('data-hv-theme')).toBe('light');            // bad token ignored
    send({ hevanti: 1, token: 'tok', type: 'display', value: { theme: 'dark', font: 4, motion: true } });
    expect(root.getAttribute('data-hv-theme')).toBe('dark');
    expect(root.getAttribute('data-hv-font')).toBe('4');
    expect(root.getAttribute('data-hv-motion')).toBe('reduce');
    expect(root.style.getPropertyValue('--hv-font-scale')).toBe('1.5');
    expect(window.Hevanti.display.get().font).toBe(4);
    expect(seen).toEqual(['dark']);
    ['data-hv-theme', 'data-hv-font', 'data-hv-motion'].forEach((a) => root.removeAttribute(a));
  });
  it('a lesson that never opted in ignores display messages', () => {
    const root = document.documentElement;
    delete window.Hevanti;
    // eslint-disable-next-line no-new-func
    new Function(bridgeSource({ token: 'tok2', progress: null, vh: 500, display: null }))();
    window.dispatchEvent(new MessageEvent('message', { data: { hevanti: 1, token: 'tok2', type: 'display', value: { theme: 'dark' } }, source: window.parent }));
    expect(root.hasAttribute('data-hv-theme')).toBe(false);
  });
});

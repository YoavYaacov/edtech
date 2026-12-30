import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Computes WCAG contrast for the token pairs the UI actually uses, in every display mode.
// (Computed from tokens.css, not eyeballed. This does NOT certify full accessibility conformance.)
const css = readFileSync('src/styles/tokens.css', 'utf8');

function block(selector) {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`missing ${selector}`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
  const vars = {};
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  return vars;
}

const light = block(':root');
const layers = {
  light: [light],
  dark: [light, block(":root[data-theme='dark']")],
  soft: [light, block(":root[data-soft='on']")],
  'soft-dark': [light, block(":root[data-theme='dark']"), block(":root[data-soft='on']"), block(":root[data-soft='on'][data-theme='dark']")],
  contrast: [light, block(":root[data-contrast='high']")],
  'dark-contrast': [light, block(":root[data-theme='dark']"), block(":root[data-contrast='high']"), block(":root[data-contrast='high'][data-theme='dark']")],
};

function resolve(theme, name, depth = 0) {
  let v;
  for (const l of layers[theme]) if (l[name] !== undefined) v = l[name];
  const ref = v?.match(/^var\((--[\w-]+)\)$/);
  if (ref && depth < 5) return resolve(theme, ref[1], depth + 1);
  return v;
}
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; })
    .reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const pairs = [
  ['--text', '--bg'], ['--text', '--surface'], ['--text', '--surface-sunken'], ['--text', '--surface-hover'],
  ['--text-muted', '--bg'], ['--text-muted', '--surface'], ['--text-muted', '--surface-sunken'],
  ['--primary', '--surface'], ['--primary', '--bg'], ['--on-primary', '--primary'], ['--on-danger', '--danger'],
  ['--danger', '--surface'], ['--danger', '--danger-tint'], ['--success', '--success-tint'], ['--warning', '--warning-tint'],
  ['--lavender-700', '--lavender-50'], ['--sky-700', '--sky-50'], ['--mint-700', '--mint-50'],
  ['--peach-700', '--peach-50'], ['--butter-700', '--butter-50'], ['--rose-700', '--rose-50'],
  ['--sky-700', '--surface'],
];

describe('display modes: text contrast (WCAG AA, 4.5:1)', () => {
  for (const theme of Object.keys(layers)) {
    it(`${theme}`, () => {
      const failures = [];
      for (const [fg, bg] of pairs) {
        const r = ratio(resolve(theme, fg), resolve(theme, bg));
        if (r < 4.5) failures.push(`${fg} on ${bg}: ${r.toFixed(2)}`);
      }
      expect(failures).toEqual([]);
    });
  }
  it('high-contrast themes reach AAA (7:1) for body text', () => {
    for (const theme of ['contrast', 'dark-contrast']) {
      expect(ratio(resolve(theme, '--text'), resolve(theme, '--surface'))).toBeGreaterThanOrEqual(7);
      expect(ratio(resolve(theme, '--text-muted'), resolve(theme, '--surface'))).toBeGreaterThanOrEqual(7);
    }
  });
  it('focus ring is visible (3:1) against surfaces in every mode', () => {
    for (const theme of Object.keys(layers)) {
      expect(ratio(resolve(theme, '--focus'), resolve(theme, '--surface'))).toBeGreaterThanOrEqual(3);
    }
  });
  it('code text (syntax colours and brace colours) reads on the code surface and on every nesting band in dark modes', () => {
    const fgs = ['--code-keyword', '--code-atom', '--code-literal', '--code-string', '--code-special', '--code-def', '--code-local',
      '--code-type', '--code-class', '--code-macro', '--code-prop-def', '--code-comment', '--code-meta', '--code-invalid',
      '--text', ...[1, 2, 3, 4, 5, 6].map((i) => `--code-brace-${i}`)];
    const bgs = ['--surface', '--surface-sunken', ...[1, 2, 3, 4, 5, 6].map((i) => `--code-block-${i}`)];
    const failures = [];
    for (const theme of ['dark', 'soft-dark']) {
      for (const fg of fgs) for (const bg of bgs) {
        const r = ratio(resolve(theme, fg), resolve(theme, bg));
        if (r < 4.5) failures.push(`${theme} ${fg} on ${bg}: ${r.toFixed(2)}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

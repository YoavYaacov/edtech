import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = (f) => readFileSync(join(__dirname, '..', f), 'utf8');
describe('motion language', () => {
  it('durations stay within 150–250ms and the tap flash is replaced, focus rings kept', () => {
    const m = css('motion.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const ms = [...m.matchAll(/--dur(?:-fast|-slow)?:\s*(\d+)ms/g)].map((x) => Number(x[1]));
    expect(Math.min(...ms)).toBeGreaterThanOrEqual(150);
    expect(Math.max(...ms)).toBeLessThanOrEqual(250);
    expect(m).toMatch(/-webkit-tap-highlight-color:\s*transparent/);
    expect(m).not.toMatch(/outline:\s*none|:focus-visible/);
  });
  it('reduced motion is honoured by the media query and by the in-app setting', () => {
    const g = css('global.css');
    expect(g).toMatch(/prefers-reduced-motion: reduce/);
    expect(g).toMatch(/data-motion='reduce'/);
  });
});

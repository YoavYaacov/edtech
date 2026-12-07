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
  it('the richer language exists: spring easing, press scale, exit, item, change and fill utilities', () => {
    const m = css('motion.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(m).toMatch(/--ease-spring:\s*cubic-bezier\(/);
    expect(m).toMatch(/:active\s*\{\s*transform:\s*scale\(/);
    ['motion-pop-out', 'motion-change', 'motion-item-in', 'motion-item-out', 'motion-fill', 'motion-stagger', 'motion-done', 'motion-drag-lift'].forEach((c) => expect(m).toContain(`.${c}`));
  });
  it('every animation duration is a token inside 150–250ms (no ad-hoc timings in the language)', () => {
    const m = css('motion.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const raw = [...m.matchAll(/(?:animation|transition)[^;{}]*?\b(\d+)ms/g)].map((x) => x[1]);
    expect(raw).toEqual([]);
  });
});

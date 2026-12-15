import { describe, it, expect } from 'vitest';
import { short } from '../SplitPartsOffer';

describe('short preview', () => {
  it('keeps short text as is', () => {
    expect(short('מצאו $x$.')).toBe('מצאו $x$.');
  });
  it('never cuts inside math', () => {
    const s = `${'א'.repeat(85)} $\\frac{17}{101}$ ועוד טקסט ארוך`;
    const out = short(s);
    expect((out.match(/\$/g) || []).length % 2).toBe(0);
    expect(out).toContain('$\\frac{17}{101}$');
  });
});

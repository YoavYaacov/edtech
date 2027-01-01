import { describe, expect, it } from 'vitest';
import { textDir } from '../textDir';

describe('textDir', () => {
  it('Hebrew is RTL even after a Latin label', () => {
    expect(textDir('I. חשבו את השטח')).toBe('rtl');
    expect(textDir('x גדול מ־5')).toBe('rtl');
  });
  it('no Latin prose (numbers, punctuation, empty) is RTL', () => {
    expect(textDir('.')).toBe('rtl');
    expect(textDir('')).toBe('rtl');
    expect(textDir('3 + 4 = 7')).toBe('rtl');
  });
  it('plain English keeps the browser choice', () => {
    expect(textDir('Hello world')).toBe('auto');
  });
});

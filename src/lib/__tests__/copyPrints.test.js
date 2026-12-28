import { beforeEach, describe, expect, it } from 'vitest';
import { classifyPaste, copiedInApp, hash, recordCopy } from '../copyPrints';

beforeEach(() => localStorage.clear());

describe('copyPrints (M18)', () => {
  it('keeps fingerprints, never the copied text', () => {
    recordCopy('Scanner reader = new Scanner(System.in);', 'lesson');
    const stored = localStorage.getItem('hv.copyPrints.v1');
    expect(stored).not.toContain('Scanner');
    expect(JSON.parse(stored)[0]).toMatchObject({ h: hash('Scannerreader=newScanner(System.in);'), s: 'lesson' });
  });

  it('a copy and its single lines count as copied in the app, spaces ignored', () => {
    recordCopy('int a = reader.nextInt();\nint b = reader.nextInt();');
    expect(copiedInApp('int a=reader.nextInt();\nint b=reader.nextInt();')).toBe(true);
    expect(copiedInApp('  int b = reader.nextInt();')).toBe(true);
    expect(copiedInApp('int c = reader.nextInt();')).toBe(false);
  });

  it('old fingerprints expire after a week', () => {
    recordCopy('int a = reader.nextInt();', 'app', Date.now() - 8 * 864e5);
    expect(copiedInApp('int a = reader.nextInt();')).toBe(false);
  });

  it('classifies a paste', () => {
    const questionText = 'כתוב תכנית.\nint a = 4, b = 8;\nSystem.out.println("Sum: " + a + b);';
    expect(classifyPaste('System.out.println("Sum: " + a + b);', { questionText })).toBe('question');
    expect(classifyPaste('if (x > 0) y++;', { questionText, before: 'int x;\nif (x > 0) y++;' })).toBe('app');
    expect(classifyPaste('public static int digits(int n) { return n < 10 ? 1 : 2; }', { questionText })).toBe('outside');
  });
});

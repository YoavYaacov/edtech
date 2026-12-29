import { describe, expect, it } from 'vitest';
import { scanBraces, levelOf, bandStyle } from '../braceScan';

const allman = [
  'class A',          // 0
  '{',                // 1
  '    void f()',     // 2
  '    {',            // 3
  '        if (x)',   // 4
  '        {',        // 5
  '            y();', // 6
  '        }',        // 7
  '    }',            // 8
  '}',                // 9
].join('\n');

describe('scanBraces', () => {
  it('gives each brace pair the level of the block it opens, and lines their level', () => {
    const { braces, lineDepth } = scanBraces(allman);
    expect(braces.map((b) => b.depth)).toEqual([1, 2, 3, 3, 2, 1]);
    expect(braces.every((b) => b.match >= 0)).toBe(true);
    expect(braces[0].match).toBe(5);
    expect(lineDepth).toEqual([0, 0, 1, 1, 2, 2, 3, 2, 1, 0]);
  });
  it('skips braces in comments, strings and chars', () => {
    const code = 'class A {\n  // }\n  /* { */\n  String s = "}{";\n  char c = \'{\';\n  String t = @"a""}";\n}';
    const { braces } = scanBraces(code);
    expect(braces).toHaveLength(2);
    expect(braces[0].match).toBe(1);
  });
  it('marks braces with no partner', () => {
    const { braces } = scanBraces('}\nclass A {\n  void f() {\n}');
    expect(braces[0].match).toBe(-1);
    expect(braces.filter((b) => b.match < 0)).toHaveLength(2);
  });
  it('handles K&R style and Java text blocks', () => {
    const { braces, lineDepth } = scanBraces('class A {\n    String s = """\n      {\n      """;\n}');
    expect(braces).toHaveLength(2);
    expect(lineDepth[0]).toBe(0);
    expect(lineDepth[1]).toBe(1);
    expect(lineDepth[4]).toBe(0);
  });
  it('cycles six colour levels', () => {
    expect([1, 6, 7, 12, 13].map(levelOf)).toEqual([1, 6, 1, 6, 1]);
  });
  it('builds one band per level, deepest on top', () => {
    expect(bandStyle(0)).toBe('');
    const s = bandStyle(2);
    expect(s.indexOf('--code-block-2')).toBeLessThan(s.indexOf('--code-block-1'));
    expect(s).toContain('calc(6px + 4ch)');
  });
});

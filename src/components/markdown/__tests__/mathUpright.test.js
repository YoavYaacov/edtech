import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import katex from 'katex';
import { describe, expect, it } from 'vitest';

// No italic in formulas (Yoav, 28.12.2026). jsdom does not draw fonts, so this pins the CSS contract; the look itself was
// checked in a browser with screenshots.
const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8');
const css = read('src/components/markdown/mathUpright.css');

describe('formulas are upright', () => {
  it('every italic font class KaTeX uses gets an upright rule', () => {
    // the classes KaTeX 0.16 actually produces for letters, Greek, \mathit, \textit and \boldsymbol
    const html = katex.renderToString('f(x)=\\alpha x+\\mathit{ab}+\\text{\\textit{t}}+\\boldsymbol{v}', { strict: 'ignore' });
    for (const cls of ['mathnormal', 'mathit', 'textit', 'boldsymbol']) {
      expect(html).toContain(cls);
      expect(css).toMatch(new RegExp(`html \\.katex \\.${cls}[\\s,{]`));
    }
    expect(css).toMatch(/font-style:\s*normal/);
    expect(css).toMatch(/font-family:\s*KaTeX_Main/);
  });

  it('is loaded wherever formulas are drawn, after KaTeX own CSS', () => {
    for (const file of ['src/components/markdown/Markdown.jsx', 'src/components/markdown/math/MathPanel.jsx']) {
      const src = read(file);
      const k = src.indexOf("katex/dist/katex.min.css");
      const u = src.indexOf("mathUpright.css");
      expect(k).toBeGreaterThan(-1);
      expect(u).toBeGreaterThan(k);
    }
  });

  it('the formula editor shows letters upright too', () => {
    expect(read('src/components/markdown/math/MathPanel.jsx')).toMatch(/letterShapeStyle\s*=\s*'upright'/);
  });
});

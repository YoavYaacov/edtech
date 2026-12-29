import { afterEach, describe, expect, it } from 'vitest';
import { buildSrcdoc } from '../lessonSandbox';
import { BRACES_JS } from '../stage/bracesScript';

function mount(html, attrs = {}) {
  document.body.innerHTML = html;
  Object.entries(attrs).forEach(([k, v]) => document.documentElement.setAttribute(k, v));
  delete window.HevantiBraces;
  // eslint-disable-next-line no-new-func
  new Function(BRACES_JS)();
}
const tick = () => new Promise((r) => setTimeout(r, 30));

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-hv-braces');
  delete window.HevantiBraces;
  delete window.scanBraces;
});

describe('lesson brace colours', () => {
  it('is injected into every lesson', () => {
    const out = buildSrcdoc('<!DOCTYPE html><html><head></head><body><pre>{}</pre></body></html>', { token: 't', progress: null, vh: 1 });
    expect(out).toContain('HevantiBraces');
  });
  it('colours each brace pair by level and keeps the text unchanged', () => {
    const code = 'class A\n{\n    void f()\n    {\n        s = "}";\n    }\n}';
    mount(`<pre class="hv-code"><span class="ln">class A</span><span class="ln">{</span>${code.split('\n').slice(2).map((l) => `<span class="ln">${l}</span>`).join('')}</pre>`);
    const pre = document.querySelector('pre');
    const br = pre.querySelectorAll('span.hv-br');
    expect(br).toHaveLength(4);                       // the "}" inside the string is not a brace
    expect(br[0].style.color).toBe(br[3].style.color);
    expect(br[1].style.color).toBe(br[2].style.color);
    expect(br[0].style.color).not.toBe(br[1].style.color);
    expect(pre.textContent).toBe(code.replace(/\n/g, ''));
    expect(window.scanBraces).toBeUndefined();        // nothing leaks into the lesson's globals
  });
  it('marks a brace with no partner and respects the opt-out', () => {
    mount('<pre>if (x) {</pre><pre data-hv-braces="0">{ }</pre>');
    const [a, b] = document.querySelectorAll('pre');
    expect(a.querySelector('span.hv-br').getAttribute('data-hv-unmatched')).toBe('1');
    expect(b.querySelector('span.hv-br')).toBeNull();
  });
  it('leaves the whole lesson alone with <html data-hv-braces="0">', () => {
    mount('<pre>{ }</pre>', { 'data-hv-braces': '0' });
    expect(document.querySelector('span.hv-br')).toBeNull();
  });
  it('colours code the lesson draws later', async () => {
    mount('<div id="out"></div>');
    document.getElementById('out').innerHTML = '<pre>while (x) { y(); }</pre>';
    await tick(); await tick();
    expect(document.querySelectorAll('#out span.hv-br')).toHaveLength(2);
  });
});

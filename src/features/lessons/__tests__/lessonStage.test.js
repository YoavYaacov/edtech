import { afterEach, describe, expect, it } from 'vitest';
import { bridgeSource, buildSrcdoc, isStageLesson, STAGE_JS } from '../lessonSandbox';

const head = (extra = '') => `<head><meta name="hevanti-display" content="1">${extra}</head>`;
const STAGE = `<!DOCTYPE html><html lang="he">${head('<meta name="hevanti-stage" content="1">')}<body>x</body></html>`;
const PLAIN = `<!DOCTYPE html><html lang="he">${head()}<body>x</body></html>`;
const init = { token: 't', progress: null, vh: 600, display: {} };

function runBridge(progress) {
  delete window.Hevanti;
  // eslint-disable-next-line no-new-func
  new Function(bridgeSource({ token: 'tok', progress, vh: 500, display: null, stage: true }))();
}
function mountStage(n, { meta = true } = {}) {
  document.head.innerHTML = meta ? '<meta name="hevanti-stage" content="1">' : '';
  document.body.innerHTML = Array.from({ length: n }, (_, k) => `<section class="hv-step" data-title="שלב ${k + 1}"><h2>כותרת ${k + 1}</h2></section>`).join('')
    + '<p id="outside">מחוץ לשלבים</p>';
  delete window.HevantiStage;
  // eslint-disable-next-line no-new-func
  new Function(STAGE_JS)();
  return Array.from(document.querySelectorAll('.hv-step'));
}
const visible = (steps) => steps.findIndex((s) => !s.hidden);

afterEach(() => {
  document.head.innerHTML = ''; document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-hv-stage');
  delete window.HevantiStage; delete window.Hevanti;
});

describe('stage lessons ("interactive TV")', () => {
  it('only a lesson that declares hevanti-stage gets the stage runtime', () => {
    expect(isStageLesson(STAGE)).toBe(true);
    expect(isStageLesson(PLAIN)).toBe(false);
    expect(buildSrcdoc(STAGE, init)).toContain('window.HevantiStage');
    expect(buildSrcdoc(PLAIN, init)).not.toContain('window.HevantiStage');
    expect(buildSrcdoc(STAGE, init)).toContain('"stage":true');
  });
  it('the injected runtime can never close its own <script> early', () => {
    const out = buildSrcdoc(STAGE, init);
    const start = out.indexOf('window.HevantiStage');
    const end = out.indexOf('</script>', start);
    expect(out.slice(start, end)).not.toMatch(/<\/script/i);
    expect(out.slice(end - 200, end)).toContain('DOMContentLoaded');   // the whole runtime is inside one element
  });
  it('shows one step at a time, with fixed prev/next arrows and numbered steps', () => {
    const steps = mountStage(5);
    expect(document.documentElement.hasAttribute('data-hv-stage')).toBe(true);
    expect(visible(steps)).toBe(0);
    expect(steps.filter((s) => !s.hidden)).toHaveLength(1);
    const prev = document.querySelector('.hv-stagebar .hv-prev'); const next = document.querySelector('.hv-stagebar .hv-next');
    expect(prev.disabled).toBe(true);
    expect(next.getAttribute('aria-label')).toBe('הבא');
    expect(document.querySelectorAll('.hv-dots button')).toHaveLength(5);
    next.click(); next.click();
    expect(visible(steps)).toBe(2);
    expect(document.querySelector('.hv-dots button[aria-current="step"]').title).toBe('שלב 3');
    prev.click();
    expect(visible(steps)).toBe(1);
    window.HevantiStage.go(4);
    expect(visible(steps)).toBe(4);
    expect(next.disabled).toBe(false);   // the ✓ finishes the lesson
    expect(next.getAttribute('aria-label')).toBe('סיום השיעורון');
  });
  it('arrow keys move in reading direction (RTL), but not while typing in a field', () => {
    const steps = mountStage(3);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(visible(steps)).toBe(1);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(visible(steps)).toBe(0);
    const input = document.createElement('input'); steps[0].appendChild(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(visible(steps)).toBe(0);
  });
  it('tells the lesson about every step change', () => {
    mountStage(3);
    const seen = [];
    window.HevantiStage.onChange((i, el) => seen.push([i, el.dataset.title]));
    window.HevantiStage.next();
    expect(seen).toEqual([[0, 'שלב 1'], [1, 'שלב 2']]);
  });
  it('does nothing without the declaration', () => {
    const steps = mountStage(3, { meta: false });
    expect(window.HevantiStage.active()).toBe(false);
    expect(document.querySelector('.hv-stagebar')).toBeNull();
    expect(steps.every((s) => !s.hidden)).toBe(true);
  });
  it('a second copy (the one inside the lesson kit) steps aside', () => {
    mountStage(2);
    const api = window.HevantiStage;
    // eslint-disable-next-line no-new-func
    new Function(STAGE_JS)();
    expect(window.HevantiStage).toBe(api);
    expect(document.querySelectorAll('.hv-stagebar')).toHaveLength(1);
  });
});

describe('stage progress', () => {
  it('keeps the step next to the lesson value and restores it; Hevanti.progress still sees only the lesson value', () => {
    const posted = [];
    const orig = window.parent.postMessage;
    window.parent.postMessage = (m) => posted.push(m);
    try {
      runBridge({ __hvStage: 1, s: { step: 2, seen: [0, 1, 2] }, v: { a: 3 } });
      expect(window.Hevanti.progress.get()).toEqual({ a: 3 });
      const steps = mountStage(4);
      expect(visible(steps)).toBe(2);
      window.Hevanti.progress.set({ a: 1 });
      window.HevantiStage.next();
      const last = posted.filter((m) => m.type === 'progress').at(-1).value;
      expect(last).toEqual({ __hvStage: 1, s: { step: 3, seen: [0, 1, 2, 3] }, v: { a: 1 } });
    } finally { window.parent.postMessage = orig; }
  });
  it('older progress (a plain lesson value) is read as the lesson value', () => {
    runBridge({ a: 2 });
    expect(window.Hevanti.progress.get()).toEqual({ a: 2 });
    expect(window.Hevanti.stageProgress.get()).toBeNull();
  });
  it('a step that is too tall is scaled down to fit (not scrolled) when the browser supports zoom', () => {
    const proto = HTMLElement.prototype;
    const saved = ['scrollHeight', 'clientHeight'].map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)]);
    const savedCSS = window.CSS;
    // content is 1000px at zoom 1 and the step box holds 800px: it fits from zoom 0.8 down
    Object.defineProperty(proto, 'scrollHeight', { configurable: true, get() { return this.classList?.contains('hv-step') ? 1000 * (parseFloat(this.style.zoom) || 1) : 0; } });
    Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return this.classList?.contains('hv-step') ? 800 : 0; } });
    window.CSS = { supports: (p, v) => p === 'zoom' && !!v };
    try {
      const steps = mountStage(2);
      const z = Number(steps[0].getAttribute('data-hv-fit'));
      expect(z).toBeLessThan(0.81);
      expect(z).toBeGreaterThanOrEqual(0.7);
      expect(steps[0].hasAttribute('data-hv-overflow')).toBe(false);
    } finally {
      saved.forEach(([k, d]) => { if (d) Object.defineProperty(proto, k, d); else delete proto[k]; });
      window.CSS = savedCSS;
    }
  });
});

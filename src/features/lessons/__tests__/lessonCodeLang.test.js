import { afterEach, describe, expect, it, vi } from 'vitest';
import { bridgeSource, readFrameMessage, STAGE_JS } from '../lessonSandbox';
import { pickCodeLang, readCodeLang, writeCodeLang } from '../codeLang';

// A bilingual stage lesson: step 1 has no code, step 2 has static code in both languages, step 3 builds its code in script.
function mount({ langs = 'java,csharp', saved = null, script = true } = {}) {
  document.head.innerHTML = `<meta name="hevanti-stage" content="1">${langs ? `<meta name="hevanti-code-langs" content="${langs}">` : ''}`;
  document.body.innerHTML = '<section class="hv-step" data-title="פתיחה"><h1>שלום</h1></section>'
    + '<section class="hv-step" data-title="קוד"><pre data-lang="java">System.out.println(1);</pre><pre data-lang="csharp">Console.WriteLine(1);</pre></section>'
    + '<section class="hv-step" data-title="דינמי"><pre id="dyn"></pre></section>';
  delete window.HevantiStage; delete window.Hevanti;
  const posted = [];
  window.Hevanti = { codeLang: { get: () => saved, set: (v) => posted.push(['lang', v]) }, done: () => posted.push(['done']) };
  // eslint-disable-next-line no-new-func
  new Function(STAGE_JS)();
  if (script) {
    window.HevantiStage.onLang((l) => { document.getElementById('dyn').textContent = l === 'csharp' ? 'Console.Write(x);' : 'System.out.print(x);'; });
  }
  return posted;
}
const bar = () => document.querySelector('.hv-stagebar');
const langBox = () => bar().querySelector('.hv-lang');
const btn = (name) => Array.from(langBox().querySelectorAll('button')).find((b) => b.textContent === name);

afterEach(() => {
  vi.useRealTimers();
  document.head.innerHTML = ''; document.body.innerHTML = '';
  ['data-hv-stage', 'data-hv-lang'].forEach((a) => document.documentElement.removeAttribute(a));
  delete window.HevantiStage; delete window.Hevanti;
  localStorage.clear();
});

describe('code language switch (Java / C#)', () => {
  it('only a lesson that declares two languages gets the switch', () => {
    mount({ langs: null });
    expect(langBox()).toBeNull();
    expect(document.documentElement.hasAttribute('data-hv-lang')).toBe(false);
    mount({ langs: 'java' });
    expect(langBox()).toBeNull();
  });
  it('shows the switch only on steps with code, always in the bottom bar', () => {
    mount();
    expect(langBox().hasAttribute('data-off')).toBe(true);    // step 1: no code
    window.HevantiStage.next();
    expect(langBox().hasAttribute('data-off')).toBe(false);
    window.HevantiStage.next();
    expect(langBox().hasAttribute('data-off')).toBe(false);   // an empty <pre> filled by script counts too
  });
  it('a choice keeps this and the following steps in the language, tells the lesson, and is saved by the app', () => {
    const posted = mount();
    expect(window.HevantiStage.lang()).toBe('java');
    expect(document.documentElement.getAttribute('data-hv-lang')).toBe('java');
    expect(document.getElementById('dyn').textContent).toBe('System.out.print(x);');
    window.HevantiStage.go(1);
    btn('C#').click();
    expect(document.documentElement.getAttribute('data-hv-lang')).toBe('csharp');
    expect(btn('C#').getAttribute('aria-pressed')).toBe('true');
    expect(btn('Java').getAttribute('aria-pressed')).toBe('false');
    expect(document.getElementById('dyn').textContent).toBe('Console.Write(x);');
    expect(posted).toEqual([['lang', 'csharp']]);
    window.HevantiStage.next();
    expect(window.HevantiStage.lang()).toBe('csharp');
    btn('Java').click();
    expect(document.getElementById('dyn').textContent).toBe('System.out.print(x);');
    expect(posted).toEqual([['lang', 'csharp'], ['lang', 'java']]);
  });
  it('opens in the language the app remembers', () => {
    mount({ saved: 'csharp' });
    expect(window.HevantiStage.lang()).toBe('csharp');
    expect(document.getElementById('dyn').textContent).toBe('Console.Write(x);');
  });
  it('the stylesheet hides the other language', () => {
    mount();
    const css = document.getElementById('hv-stage-css').textContent;
    expect(css).toContain('html[data-hv-lang=java] [data-lang=csharp]');
    expect(css).toContain('html[data-hv-lang=csharp] [data-lang=java]');
  });
});

describe('finishing the lesson (the ✓ on the last step)', () => {
  it('turns green, shows "הושלם", then asks the app to go back', () => {
    vi.useFakeTimers();
    const posted = mount();
    const next = bar().querySelector('.hv-next');
    window.HevantiStage.go(2);
    expect(next.hasAttribute('data-done')).toBe(true);
    next.click();
    expect(next.hasAttribute('data-finished')).toBe(true);
    const tip = bar().querySelector('.hv-donetip');
    expect(tip.textContent).toBe('הושלם');
    expect(tip.hasAttribute('data-show')).toBe(true);
    expect(posted).toEqual([]);
    next.click();                       // a second press does not finish twice
    vi.advanceTimersByTime(1000);
    expect(posted).toEqual([['done']]);
  });
  it('the arrow on other steps still moves on', () => {
    const posted = mount();
    bar().querySelector('.hv-next').click();
    expect(window.HevantiStage.current()).toBe(1);
    expect(posted).toEqual([]);
  });
});

describe('the bridge', () => {
  it('passes the language in and out, and the finish', () => {
    delete window.Hevanti;
    const sent = [];
    const spy = vi.spyOn(window.parent, 'postMessage').mockImplementation((m) => sent.push(m));
    // eslint-disable-next-line no-new-func
    new Function(bridgeSource({ token: 'tok', progress: null, vh: 500, display: null, stage: true, codeLang: 'csharp' }))();
    expect(window.Hevanti.codeLang.get()).toBe('csharp');
    window.Hevanti.codeLang.set('python');             // not a lesson language: ignored
    window.Hevanti.codeLang.set('java');
    window.Hevanti.done();
    expect(sent.map((m) => [m.type, m.value])).toEqual([['codeLang', 'java'], ['done', undefined]]);
    spy.mockRestore();
  });
  it('the shell accepts only valid language and finish messages', () => {
    const w = {};
    const ev = (data) => ({ source: w, data: { hevanti: 1, token: 't', ...data } });
    expect(readFrameMessage(ev({ type: 'codeLang', value: 'csharp' }), w, 't')).toEqual({ type: 'codeLang', value: 'csharp' });
    expect(readFrameMessage(ev({ type: 'codeLang', value: '<x>' }), w, 't')).toBeNull();
    expect(readFrameMessage(ev({ type: 'done' }), w, 't')).toEqual({ type: 'done' });
    expect(readFrameMessage(ev({ type: 'done' }), {}, 't')).toBeNull();
  });
});

describe('which language a lesson opens in', () => {
  it('own last choice, then the student\'s language in the course, then the course, then Java', () => {
    expect(pickCodeLang({ saved: 'java', enrollment: 'csharp', course: 'csharp' })).toBe('java');
    expect(pickCodeLang({ saved: null, enrollment: 'csharp', course: 'java' })).toBe('csharp');
    expect(pickCodeLang({ saved: null, enrollment: null, course: 'csharp' })).toBe('csharp');
    expect(pickCodeLang({ saved: null, enrollment: 'python', course: null })).toBe('java');
  });
  it('remembers the choice per user and course', () => {
    writeCodeLang('u1', 'c1', 'csharp');
    expect(readCodeLang('u1', 'c1')).toBe('csharp');
    expect(readCodeLang('u1', 'c2')).toBeNull();
    expect(readCodeLang('u2', 'c1')).toBeNull();
  });
});

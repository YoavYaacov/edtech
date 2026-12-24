/* "הבנתי" lesson stage runtime v1 ("interactive TV").
   Each <section class="hv-step"> fills one screen. The prev/next arrows sit in a fixed bar at the bottom, there is no
   scrolling, and a step whose content is a little too tall is scaled down to fit (never below MIN_FIT; past that the
   step itself scrolls, as a last resort for very large font settings).
   Active only when the lesson declares <meta name="hevanti-stage" content="1">.
   The app injects this script into every such lesson. The lesson kit ships the same file (js/hv-stage.js) so a lesson
   also works when opened on its own; the second copy sees window.HevantiStage and does nothing.
   API: window.HevantiStage = { active(), current(), count(), go(i), next(), prev(), onChange(fn(i, stepEl)), refit(),
        lang(), setLang(l), onLang(fn(l)) }.
   Code language (Java / C#): a lesson that declares <meta name="hevanti-code-langs" content="java,csharp"> gets a
   switch in the bottom bar on every step that shows code (pre, code, [data-lang], or data-hv-code="1"; data-hv-code="0"
   hides it). The choice is <html data-hv-lang>, elements marked data-lang="java" / data-lang="csharp" show only in their
   language, and onLang(fn) lets the lesson redraw code it builds in script. The app remembers the choice (window.Hevanti.codeLang).
   Last step: the ✓ finishes the lesson (green, "הושלם", then window.Hevanti.done() takes the app back to where the user came from).
   Plain script: no modules, no network, no storage (progress goes through window.Hevanti when the app provides it). */
(function () {
  'use strict';
  if (window.HevantiStage) return;
  var MAX_STEPS = 7, MIN_FIT = 0.7;
  var doc = document, root = doc.documentElement;
  var steps = [], cur = 0, seen = [], listeners = [], ready = false, active = false, pending = null;
  var bar, prevBtn, nextBtn, dots, count, live, raf = 0, zoomOk = false;
  var store = window.Hevanti && window.Hevanti.stageProgress ? window.Hevanti.stageProgress : null;
  var LANG_NAMES = { java: 'Java', csharp: 'C#' };
  var langs = null, lang = 'java', langListeners = [], langBox = null, langBtns = {}, finished = false, doneTip = null;
  var langStore = window.Hevanti && window.Hevanti.codeLang ? window.Hevanti.codeLang : null;

  var api = {
    version: 1, maxSteps: MAX_STEPS,
    active: function () { return active; },
    current: function () { return cur; },
    count: function () { return steps.length; },
    go: function (i) { if (ready) show(i); else pending = i; },
    next: function () { api.go(cur + 1); },
    prev: function () { api.go(cur - 1); },
    onChange: function (fn) { if (typeof fn !== 'function') return; listeners.push(fn); if (ready) call(fn); },
    refit: function () { schedule(); },
    lang: function () { resolveLang(); return lang; },
    setLang: function (l) { setLang(l, true); },
    onLang: function (fn) { if (typeof fn !== 'function') return; langListeners.push(fn); if (ready) callLang(fn); }
  };
  window.HevantiStage = Object.freeze(api);

  var STYLE = [
    'html[data-hv-stage],html[data-hv-stage] body{height:100%;margin:0;overflow:hidden!important}',
    /* the app's own background shows around the step (no second box around the lesson card) */
    'html[data-hv-stage],html[data-hv-stage] body{background:transparent!important}',
    /* only the steps and the bar are shown: anything else in the page stays out of the screen and out of the tab order */
    'html[data-hv-stage] body{visibility:hidden}',
    'html[data-hv-stage] .hv-step{visibility:visible;position:fixed!important;box-sizing:border-box;margin:0!important;overflow:hidden;max-width:none!important;max-height:none!important}',
    'html[data-hv-stage] .hv-step[hidden]{display:none!important}',
    'html[data-hv-stage] .hv-step[data-hv-overflow]{overflow-y:auto;overscroll-behavior:contain}',
    '.hv-stagebar{visibility:visible;position:fixed;inset-inline:0;bottom:0;z-index:2147483000;box-sizing:border-box;height:var(--hv-bar-h);',
    'display:flex;align-items:center;justify-content:space-between;gap:.5rem;padding:0 .5rem calc(env(safe-area-inset-bottom,0px));',
    'font-family:var(--hv-font,inherit);direction:rtl}',
    '.hv-stagebar button{font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}',
    '.hv-arrow{flex:none;width:2.75rem;height:2.75rem;border-radius:999px;display:grid;place-items:center;padding:0;',
    'border:1px solid var(--hv-border,#E2E5EE);background:var(--hv-surface,#fff);color:var(--hv-primary,#5B53C9);transition:background-color .15s,transform .15s}',
    '.hv-arrow svg{width:1.35rem;height:1.35rem;display:block}',
    '.hv-arrow.hv-next{background:var(--hv-primary,#5B53C9);border-color:var(--hv-primary,#5B53C9);color:var(--hv-on-primary,#fff)}',
    '.hv-arrow:hover:not(:disabled){transform:scale(1.06)}',
    '.hv-arrow:disabled{opacity:.35;cursor:default}',
    '.hv-arrow.hv-next[data-done]{background:var(--hv-surface,#fff);border-color:var(--hv-border,#E2E5EE);color:var(--hv-ok,#2B7A53);opacity:1;transition:background-color .25s,border-color .25s,color .25s,transform .25s}',
    '.hv-arrow.hv-next[data-done][data-finished]{background:var(--hv-ok,#2B7A53);border-color:var(--hv-ok,#2B7A53);color:#fff;transform:scale(1.08)}',
    '.hv-donewrap{position:relative;flex:none;display:flex}',
    '.hv-donetip{position:absolute;bottom:calc(100% + .35rem);left:50%;transform:translateX(-50%);white-space:nowrap;pointer-events:none;',
    'font-family:"Rubik",var(--hv-font,inherit);font-size:.8125rem;font-weight:500;color:var(--hv-ok,#2B7A53);opacity:0}',
    '.hv-donetip[data-show]{animation:hv-donetip 1.1s cubic-bezier(0.22,1,0.36,1) forwards}',
    '@keyframes hv-donetip{0%{opacity:0;transform:translate(-50%,.35rem)}25%{opacity:1;transform:translate(-50%,0)}70%{opacity:1}100%{opacity:0;transform:translate(-50%,-.4rem)}}',
    /* code language switch: two pastel pills, in the bar so it is always in the same place and never covers the lesson */
    '.hv-lang{flex:none;display:inline-flex;direction:ltr;gap:2px;padding:2px;border:1px solid var(--hv-border,#E2E5EE);border-radius:999px;background:var(--hv-surface,#fff)}',
    '.hv-lang[data-off]{visibility:hidden}',
    '.hv-lang button{min-width:2.9rem;height:2.4rem;padding:0 .6rem;border:0;border-radius:999px;background:transparent;color:var(--hv-muted,#646A80);',
    'font-family:var(--hv-font-code,monospace);font-size:.8125rem;font-weight:600;transition:background-color .15s,color .15s}',
    '.hv-lang button[aria-pressed=true]{background:color-mix(in srgb,var(--hv-c2,#d55e00) 22%,var(--hv-surface,#fff));color:var(--hv-text,#1a1d2b)}',
    'html[data-hv-lang=java] [data-lang=csharp],html[data-hv-lang=csharp] [data-lang=java]{display:none!important}',
    '.hv-dots{display:flex;align-items:center;justify-content:center;gap:.25rem;margin:0;padding:0;list-style:none;flex:1;min-width:0}',
    '.hv-dots button{min-width:2.75rem;height:2.75rem;padding:0 .25rem;border:0;background:none;display:grid;place-items:center;color:var(--hv-muted,#646A80)}',
    '.hv-dots button span{min-width:1.75rem;height:1.75rem;padding:0 .4rem;box-sizing:border-box;border-radius:999px;display:grid;place-items:center;',
    'font-size:.8125rem;font-weight:500;background:var(--hv-sunken,#EFF1F7);transition:background-color .2s,color .2s}',
    '.hv-dots button[data-seen] span{background:color-mix(in srgb,var(--hv-ok,#2B7A53) 16%,var(--hv-surface,#fff));color:var(--hv-ok,#2B7A53)}',
    '.hv-dots button[aria-current=step] span{background:var(--hv-primary,#5B53C9);color:var(--hv-on-primary,#fff);font-weight:600}',
    '.hv-count{display:none;flex:1;text-align:center;font-size:.875rem;font-variant-numeric:tabular-nums;color:var(--hv-muted,#646A80)}',
    '@media (max-width:30rem){.hv-dots{display:none}.hv-count{display:block}}',
    '.hv-stagebar :focus-visible{outline:3px solid var(--hv-focus,#5B53C9);outline-offset:2px}',
    '.hv-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}'
  ].join('');

  // RTL: "previous" points right, "next" points left.
  var ARROW_PREV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  var ARROW_NEXT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>';
  var CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  function titleOf(s, k) {
    var t = s.getAttribute('data-title') || ((s.querySelector('h1,h2,h3') || {}).textContent || '');
    t = String(t).replace(/\s+/g, ' ').trim();
    return t || ('שלב ' + (k + 1));
  }
  function call(fn) { try { fn(cur, steps[cur]); } catch (e) { if (window.console) console.error(e); } }
  function reduced() {
    return root.getAttribute('data-hv-motion') === 'reduce'
      || !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // ---- layout + fit ------------------------------------------------------------------------------------------
  function px(v) { return Math.round(v * 100) / 100 + 'px'; }
  function geometry() {
    var W = root.clientWidth || window.innerWidth, H = window.innerHeight || root.clientHeight;
    var barH = bar.getBoundingClientRect().height;
    var gap = W < 560 ? 4 : 12;
    var maxW = 16 * 60; // 60rem at the default size: a wide screen still reads like one page, not a strip
    var w = Math.min(W - 2 * gap, maxW), h = Math.max(120, H - barH - gap);
    root.style.setProperty('--hv-stage-h', Math.round(h) + 'px');
    root.style.setProperty('--hv-stage-w', Math.round(w) + 'px');
    return { top: gap, left: (W - w) / 2, w: w, h: h };
  }
  function apply(s, g, z) {
    s.style.zoom = z === 1 ? '' : String(z);
    s.style.top = px(g.top / z); s.style.left = px(g.left / z);
    s.style.width = px(g.w / z); s.style.height = px(g.h / z);
  }
  function fits(s) { return s.scrollHeight <= s.clientHeight + 1 && s.scrollWidth <= s.clientWidth + 1; }
  function fit() {
    raf = 0;
    var s = steps[cur]; if (!s || !bar) return;
    var g = geometry();
    s.removeAttribute('data-hv-overflow');
    apply(s, g, 1);
    var z = 1;
    if (!fits(s)) {
      if (zoomOk) {
        apply(s, g, MIN_FIT);
        if (fits(s)) {
          var lo = MIN_FIT, hi = 1;
          for (var n = 0; n < 7; n++) { var mid = (lo + hi) / 2; apply(s, g, mid); if (fits(s)) lo = mid; else hi = mid; }
          z = lo; apply(s, g, z);
        } else { z = MIN_FIT; s.setAttribute('data-hv-overflow', ''); }
      } else s.setAttribute('data-hv-overflow', '');
    }
    if (s.hasAttribute('data-hv-overflow')) root.setAttribute('data-hv-overflow', String(cur + 1));
    else if (root.getAttribute('data-hv-overflow') === String(cur + 1)) root.removeAttribute('data-hv-overflow');
    s.setAttribute('data-hv-fit', String(Math.round(z * 100) / 100));
  }
  function schedule() { if (ready && !raf) raf = requestAnimationFrame(fit); }

  // ---- navigation --------------------------------------------------------------------------------------------
  function show(i, opts) {
    i = Math.max(0, Math.min(steps.length - 1, Number(i) || 0));
    var dir = i > cur ? 1 : -1, changed = i !== cur || !(opts && opts.initial);
    cur = i;
    if (seen.indexOf(i) < 0) seen.push(i);
    steps.forEach(function (s, k) { s.hidden = k !== i; });
    Array.prototype.forEach.call(dots.children, function (li, k) {
      var b = li.firstChild;
      if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      if (seen.indexOf(k) >= 0 && k !== i) b.setAttribute('data-seen', ''); else b.removeAttribute('data-seen');
    });
    var last = i === steps.length - 1;
    prevBtn.disabled = i === 0;
    nextBtn.disabled = false;
    if (last) { nextBtn.setAttribute('data-done', ''); nextBtn.innerHTML = CHECK; nextBtn.title = 'סיום השיעורון'; nextBtn.setAttribute('aria-label', 'סיום השיעורון'); }
    else { nextBtn.removeAttribute('data-done'); nextBtn.removeAttribute('data-finished'); nextBtn.innerHTML = ARROW_NEXT; nextBtn.title = 'הבא'; nextBtn.setAttribute('aria-label', 'הבא'); }
    updateLangBox();
    count.textContent = (i + 1) + ' מתוך ' + steps.length;
    fit();
    if (store) { try { store.set({ step: i, seen: seen.slice() }); } catch (e) { /* ignore */ } }
    if (opts && opts.initial) { listeners.forEach(call); return; }
    live.textContent = 'שלב ' + (i + 1) + ' מתוך ' + steps.length + ': ' + titleOf(steps[i], i);
    var s = steps[i];
    if (changed && !reduced() && s.animate) {
      s.animate([{ opacity: 0, transform: 'translateX(' + (dir * -14) + 'px)' }, { opacity: 1, transform: 'none' }],
        { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
    if (doc.activeElement && doc.activeElement.disabled !== undefined && doc.activeElement.disabled) {
      var h = s.querySelector('h1,h2,h3');
      if (h) { if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    }
    listeners.forEach(call);
    try { doc.dispatchEvent(new CustomEvent('hv:step', { detail: { index: i } })); } catch (e) { /* old browsers */ }
  }

  // ---- code language ----------------------------------------------------------------------------------------
  function callLang(fn) { try { fn(lang); } catch (e) { if (window.console) console.error(e); } }
  function readLangs() {
    var m = doc.querySelector('meta[name="hevanti-code-langs"]');
    if (!m) return null;
    var l = String(m.getAttribute('content') || '').split(/[\s,]+/).filter(function (k, n, a) { return LANG_NAMES[k] && a.indexOf(k) === n; });
    return l.length > 1 ? l : null;
  }
  // The lesson's own script may ask for the language before the stage starts (it runs before DOMContentLoaded).
  var langResolved = false;
  function resolveLang() {
    if (langResolved) return;
    if (!doc.head || (!ready && doc.readyState === 'loading' && !doc.body)) return; // <head> not parsed yet: ask again later
    langResolved = true;
    langs = readLangs();
    if (!langs) return;
    var want = null;
    if (langStore) { try { want = langStore.get(); } catch (e) { want = null; } }
    lang = langs.indexOf(want) >= 0 ? want : (langs.indexOf('java') >= 0 ? 'java' : langs[0]);
    root.setAttribute('data-hv-lang', lang);
  }
  function hasCode(s) {
    if (!s) return false;
    var f = s.getAttribute('data-hv-code');
    if (f === '0') return false;
    return f === '1' || !!s.querySelector('pre,code,[data-lang],[data-hv-code="1"]');
  }
  function updateLangBox() {
    if (!langBox) return;
    if (hasCode(steps[cur])) langBox.removeAttribute('data-off'); else langBox.setAttribute('data-off', '');
  }
  function setLang(l, save) {
    if (!langs || langs.indexOf(l) < 0) return;
    var changed = l !== lang;
    lang = l;
    root.setAttribute('data-hv-lang', l);
    Object.keys(langBtns).forEach(function (k) { langBtns[k].setAttribute('aria-pressed', String(k === l)); });
    if (save && langStore) { try { langStore.set(l); } catch (e) { /* ignore */ } }
    if (!changed || !ready) return;
    langListeners.forEach(callLang);
    try { doc.dispatchEvent(new CustomEvent('hv:lang', { detail: { lang: l } })); } catch (e) { /* old browsers */ }
    if (live) live.textContent = 'שפת הקוד: ' + LANG_NAMES[l];
    updateLangBox();
    schedule();
  }
  function buildLang() {
    langBox = doc.createElement('div'); langBox.className = 'hv-lang'; langBox.setAttribute('role', 'group'); langBox.setAttribute('aria-label', 'שפת התכנות');
    langs.forEach(function (k) {
      var b = doc.createElement('button');
      b.type = 'button'; b.dir = 'ltr'; b.textContent = LANG_NAMES[k]; b.title = 'הקוד ב־' + LANG_NAMES[k];
      b.setAttribute('aria-pressed', String(k === lang));
      b.addEventListener('click', function () { setLang(k, true); });
      langBtns[k] = b; langBox.appendChild(b);
    });
    return langBox;
  }

  // ---- finish (the ✓ on the last step) -----------------------------------------------------------------------
  function finish() {
    if (finished) return;
    finished = true;
    nextBtn.setAttribute('data-finished', '');
    nextBtn.setAttribute('aria-label', 'השיעורון הושלם');
    live.textContent = 'השיעורון הושלם';
    var fast = reduced();
    if (doneTip) { doneTip.removeAttribute('data-show'); void doneTip.offsetWidth; doneTip.setAttribute('data-show', ''); }
    var H = window.Hevanti;
    setTimeout(function () {
      if (H && typeof H.done === 'function') { try { H.done(); } catch (e) { /* ignore */ } }
      // stays on this screen when no app is there to go back to (a lesson opened on its own): the ✓ can finish again
      setTimeout(function () { finished = false; nextBtn.removeAttribute('data-finished'); if (doneTip) doneTip.removeAttribute('data-show'); }, 1500);
    }, fast ? 350 : 1000);
  }

  function button(cls, label, html) {
    var b = doc.createElement('button');
    b.type = 'button'; b.className = cls; b.title = label; b.setAttribute('aria-label', label); b.innerHTML = html;
    return b;
  }
  function build() {
    var st = doc.createElement('style'); st.id = 'hv-stage-css'; st.textContent = STYLE; doc.head.appendChild(st);
    bar = doc.createElement('nav'); bar.className = 'hv-stagebar'; bar.setAttribute('aria-label', 'מעבר בין שלבים');
    prevBtn = button('hv-arrow hv-prev', 'הקודם', ARROW_PREV);
    nextBtn = button('hv-arrow hv-next', 'הבא', ARROW_NEXT);
    dots = doc.createElement('ol'); dots.className = 'hv-dots';
    steps.forEach(function (s, k) {
      var li = doc.createElement('li'), b = doc.createElement('button'), t = titleOf(s, k), n = doc.createElement('span');
      b.type = 'button'; b.title = t; b.setAttribute('aria-label', 'שלב ' + (k + 1) + ': ' + t);
      n.textContent = String(k + 1); b.appendChild(n);
      b.addEventListener('click', function () { show(k); });
      li.appendChild(b); dots.appendChild(li);
    });
    count = doc.createElement('span'); count.className = 'hv-count'; count.setAttribute('aria-hidden', 'true');
    live = doc.createElement('span'); live.className = 'hv-sr'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
    prevBtn.addEventListener('click', function () { show(cur - 1); });
    nextBtn.addEventListener('click', function () { if (cur === steps.length - 1) finish(); else show(cur + 1); });
    var doneWrap = doc.createElement('span'); doneWrap.className = 'hv-donewrap';
    doneTip = doc.createElement('span'); doneTip.className = 'hv-donetip'; doneTip.setAttribute('aria-hidden', 'true'); doneTip.textContent = 'הושלם';
    doneWrap.appendChild(nextBtn); doneWrap.appendChild(doneTip);
    bar.appendChild(prevBtn); bar.appendChild(dots); bar.appendChild(count);
    if (langs) bar.appendChild(buildLang());
    bar.appendChild(doneWrap); bar.appendChild(live);
    doc.body.appendChild(bar);
  }

  function typing(t) {
    if (!t || !t.tagName) return false;
    var n = t.tagName.toLowerCase();
    return n === 'input' || n === 'textarea' || n === 'select' || t.isContentEditable;
  }
  function onKey(e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || typing(e.target)) return;
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'PageDown') { e.preventDefault(); show(cur + 1); }
    else if (k === 'ArrowRight' || k === 'PageUp') { e.preventDefault(); show(cur - 1); }
  }

  function init() {
    if (!doc.querySelector('meta[name="hevanti-stage"][content="1"]')) return;
    steps = Array.prototype.slice.call(doc.querySelectorAll('.hv-step'));
    if (!steps.length) return;
    active = true;
    if (steps.length > MAX_STEPS && window.console) console.warn('hevanti-stage: ' + steps.length + ' steps (max ' + MAX_STEPS + ')');
    // window.CSS: the style text above must not shadow it (it did, so steps were never scaled down)
    zoomOk = !!(window.CSS && window.CSS.supports && window.CSS.supports('zoom', '0.5'));
    root.setAttribute('data-hv-stage', '');
    root.style.setProperty('--hv-bar-h', 'calc(3.5rem + env(safe-area-inset-bottom, 0px))');
    resolveLang();
    build();
    var saved = null;
    if (store) { try { saved = store.get(); } catch (e) { saved = null; } }
    if (saved && Array.isArray(saved.seen)) seen = saved.seen.filter(function (k) { return k === (k | 0) && k >= 0 && k < steps.length; });
    var start = pending !== null ? pending : (saved && saved.step === (saved.step | 0) ? saved.step : 0);
    ready = true;
    show(start, { initial: true });
    langListeners.forEach(callLang);
    window.addEventListener('resize', schedule);
    doc.addEventListener('keydown', onKey);
    // content that changes size (an opened <details>, a lab that adds rows, an image, the font) refits the step
    var mo = new MutationObserver(function (list) {
      for (var n = 0; n < list.length; n++) {
        var r = list[n];
        if (r.target === bar || bar.contains(r.target)) continue;
        if (r.type === 'attributes' && steps.indexOf(r.target) >= 0 && /^(style|hidden|data-hv-)/.test(r.attributeName || '')) continue;
        schedule(); return;
      }
    });
    mo.observe(doc.body, { childList: true, subtree: true, attributes: true, characterData: true });
    doc.addEventListener('load', schedule, true);
    doc.addEventListener('toggle', schedule, true);
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(schedule);
    if (window.Hevanti && window.Hevanti.display && window.Hevanti.display.onChange) window.Hevanti.display.onChange(function () { schedule(); });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
})();

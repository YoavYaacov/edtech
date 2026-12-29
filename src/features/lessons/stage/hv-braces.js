/* "הבנתי" lesson code braces v1. The app injects this script into every lesson (see bracesScript.js, which puts the shared
   scanner components/code/braceScan.js in front of it, so scanBraces and levelOf are in scope).
   Every "{" and its "}" in the lesson's code get one colour per nesting level, as in the app's code editor, so students
   see where each block opens and closes. Only the colour of the brace characters changes: nothing moves, the text stays
   the same. Code = pre, code, .hv-code (outermost one). A lesson or an element can opt out with data-hv-braces="0".
   The colours follow the code's own background (light palette on light code, dark palette on dark code).
   Code the lesson redraws later (innerHTML / new elements) is coloured again; edits inside existing text are left alone. */
(function () {
  'use strict';
  if (window.HevantiBraces) return;
  window.HevantiBraces = { version: 1 };
  var doc = document;
  var ROOTS = 'pre, code, .hv-code';
  var SKIP = 'textarea, input, script, style, [contenteditable], [data-hv-braces="0"]';
  var LIGHT = ['#2E6BD1', '#A26B06', '#7346C9', '#137A71', '#B23A73', '#B9550F'];
  var DARK = ['#8DB8FF', '#F0C75E', '#BFA6FF', '#6FD3C6', '#F29AC3', '#FFB27A'];
  var busy = false, raf = 0;

  function disabled() { return doc.documentElement.getAttribute('data-hv-braces') === '0'; }

  function isDark(el) {
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
      var bg = getComputedStyle(n).backgroundColor;
      var m = bg && bg.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
      if (m && (m[4] === undefined || parseFloat(m[4]) > 0.5)) {
        return (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) < 128;
      }
    }
    return doc.documentElement.getAttribute('data-hv-theme') === 'dark';
  }

  function unwrap(root) {
    var old = root.querySelectorAll('span.hv-br');
    for (var i = 0; i < old.length; i++) old[i].replaceWith(doc.createTextNode(old[i].textContent));
    root.normalize();
  }

  function paint(root) {
    var text = root.textContent || '';
    if (root.__hvBraces === text) return;          // already coloured and unchanged
    if (root.querySelector('span.hv-br')) unwrap(root);
    if (text.indexOf('{') < 0 && text.indexOf('}') < 0) { root.__hvBraces = text; return; }
    var scan = scanBraces(text), braces = scan.braces;
    if (!braces.length) { root.__hvBraces = text; return; }
    var palette = isDark(root) ? DARK : LIGHT;
    // walk the text nodes in order, keeping a running offset into root.textContent
    var walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [], node;
    while ((node = walker.nextNode())) nodes.push(node);
    var off = 0, bi = 0;
    for (var k = 0; k < nodes.length && bi < braces.length; k++) {
      var t = nodes[k], len = t.nodeValue.length, end = off + len;
      var skip = t.parentElement && t.parentElement.closest(SKIP);
      var mine = [];
      while (bi < braces.length && braces[bi].pos < end) { if (!skip) mine.push(braces[bi]); bi++; }
      if (mine.length) {
        var frag = doc.createDocumentFragment(), last = 0, s = t.nodeValue;
        for (var j = 0; j < mine.length; j++) {
          var at = mine[j].pos - off;
          if (at > last) frag.appendChild(doc.createTextNode(s.slice(last, at)));
          var sp = doc.createElement('span');
          sp.className = 'hv-br';
          sp.textContent = s[at];
          if (mine[j].match < 0) sp.setAttribute('data-hv-unmatched', '1');
          else sp.style.color = palette[levelOf(mine[j].depth) - 1];
          frag.appendChild(sp);
          last = at + 1;
        }
        if (last < s.length) frag.appendChild(doc.createTextNode(s.slice(last)));
        t.replaceWith(frag);
      }
      off = end;
    }
    root.__hvBraces = root.textContent;
  }

  function run() {
    raf = 0;
    if (disabled()) return;
    busy = true;
    try {
      var all = doc.querySelectorAll(ROOTS);
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el.parentElement && el.parentElement.closest(ROOTS)) continue;   // outermost code element only
        if (el.closest(SKIP)) continue;
        try { paint(el); } catch (e) { /* a lesson's odd markup: leave that block as it is */ }
      }
    } finally { busy = false; }
  }

  function schedule() { if (!raf) raf = (window.requestAnimationFrame || setTimeout)(run); }

  var style = doc.createElement('style');
  style.id = 'hv-braces';
  style.textContent = 'span.hv-br{font-weight:700}span.hv-br[data-hv-unmatched]{outline:1.5px dashed currentColor;outline-offset:1px;border-radius:2px}';
  (doc.head || doc.documentElement).appendChild(style);

  function start() {
    run();
    if (window.MutationObserver) {
      new MutationObserver(function () { if (!busy) schedule(); }).observe(doc.body || doc.documentElement, { childList: true, subtree: true });
    }
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start);
  else start();
})();

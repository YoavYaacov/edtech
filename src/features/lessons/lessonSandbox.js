import { FONT_CSS } from './lessonFonts';
import STAGE_JS from './stage/hv-stage.js?raw';
import { BRACES_JS } from './stage/bracesScript';

// Isolation of lesson code. Three independent layers:
//  1. <iframe sandbox="allow-scripts"> WITHOUT allow-same-origin => opaque origin: no access to the app's DOM,
//     cookies, localStorage/sessionStorage, IndexedDB or Supabase session; no top navigation, popups, forms, downloads.
//  2. A strict CSP <meta> that is the FIRST thing in the document's <head>: no network of any kind
//     (connect/frame/object/form-action/base-uri), only inline script/style and data:/blob: media.
//  3. The document is re-serialised from a parsed DOM, so injected markup can never end up inside a comment/attribute.
// The only channel to the shell is postMessage, validated by source window + per-mount token.

export const SANDBOX = 'allow-scripts';

export const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "worker-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// ---- display settings for lessons that opt in (<meta name="hevanti-display" content="1">) ----
// The app sends its resolved display settings; the lesson gets them as attributes on <html> and CSS variables, plus a
// small base stylesheet (tokens). Lessons that do not opt in are left exactly as authored (their own colors/sizes).
export const FONT_SCALE = { 1: 1, 2: 1.125, 3: 1.25, 4: 1.5 };
export function normalizeDisplay(v) {
  const d = v && typeof v === 'object' ? v : {};
  return {
    theme: d.theme === 'dark' ? 'dark' : 'light',
    font: [1, 2, 3, 4].includes(Number(d.font)) ? Number(d.font) : 1,
    contrast: d.contrast === true, soft: d.soft === true, reading: d.reading === true, motion: d.motion === true,
  };
}
export function displayAttrs(v) {
  const d = normalizeDisplay(v);
  const a = { 'data-hv-theme': d.theme, 'data-hv-font': String(d.font) };
  if (d.contrast) a['data-hv-contrast'] = 'high';
  if (d.soft) a['data-hv-soft'] = 'on';
  if (d.reading) a['data-hv-reading'] = 'relaxed';
  if (d.motion) a['data-hv-motion'] = 'reduce';
  return a;
}
export const supportsDisplay = (doc) => !!doc.head.querySelector('meta[name="hevanti-display"]');
// "Interactive TV" lessons: one screen per step, fixed arrows, no scrolling (stage/hv-stage.js). The app sizes the frame to
// the screen instead of to the content.
export const supportsStage = (doc) => !!doc.head.querySelector('meta[name="hevanti-stage"][content="1"]');
export function isStageLesson(html) {
  return supportsStage(new DOMParser().parseFromString(String(html ?? ''), 'text/html'));
}
export { STAGE_JS };
// Script text inside <script>: "</script" (any case) would end the element early.
const scriptSafe = (code) => String(code).replace(/<\/(script)/gi, '<\\/$1');

// Tokens a lesson can use as var(--hv-*). Figures (graphs, diagrams, drawings) sit on --hv-figure-bg, which stays light in
// every mode, and use --hv-c1..c6 (colorblind-safe, identical in every mode) so colors keep their pedagogical meaning.
export const DISPLAY_CSS = `
:root{--hv-font-scale:1;--hv-lh:1.6;color-scheme:light;
--hv-bg:#fff;--hv-surface:#fff;--hv-sunken:#f0f2f6;--hv-text:#1a1d2b;--hv-muted:#5b6176;--hv-border:#e4e7ee;
--hv-primary:#4f47bd;--hv-on-primary:#fff;--hv-focus:#5b53c9;--hv-ok:#1f7048;--hv-warn:#735a06;--hv-bad:#a3304d;
--hv-figure-bg:#fff;--hv-figure-ink:#1a1d2b;
--hv-c1:#0072b2;--hv-c2:#d55e00;--hv-c3:#009e73;--hv-c4:#cc79a7;--hv-c5:#e69f00;--hv-c6:#56b4e9}
:root[data-hv-theme=dark]{color-scheme:dark;--hv-bg:#0f1117;--hv-surface:#171a23;--hv-sunken:#1e222d;--hv-text:#e9ebf3;--hv-muted:#a4aac0;--hv-border:#2a2f3d;
--hv-primary:#8f89f7;--hv-on-primary:#14122e;--hv-focus:#a9a4ff;--hv-ok:#73d3a3;--hv-warn:#e8c95e;--hv-bad:#f28ca6}
:root[data-hv-soft=on]{--hv-bg:#f3f1ec;--hv-surface:#fbfaf7;--hv-sunken:#ece9e2;--hv-text:#2b2d36;--hv-muted:#5e6070;--hv-border:#ddd9cf;--hv-figure-bg:#fbfaf7}
:root[data-hv-soft=on][data-hv-theme=dark]{--hv-bg:#15161b;--hv-surface:#1c1e25;--hv-sunken:#23252e;--hv-text:#d9dbe3;--hv-muted:#9ea3b6;--hv-border:#2e313c;--hv-figure-bg:#fbfaf7}
:root[data-hv-contrast=high]{--hv-bg:#fff;--hv-surface:#fff;--hv-sunken:#eef0f4;--hv-text:#000;--hv-muted:#2c3042;--hv-border:#5a5f73;--hv-primary:#2f2799;--hv-focus:#1b14a6}
:root[data-hv-contrast=high][data-hv-theme=dark]{--hv-bg:#000;--hv-surface:#0a0b0f;--hv-sunken:#16181f;--hv-text:#fff;--hv-muted:#d6d9e6;--hv-border:#a9aec4;--hv-primary:#b9b5ff;--hv-on-primary:#000;--hv-focus:#ffe56b}
:root[data-hv-reading=relaxed]{--hv-lh:1.85}
html{font-size:calc(100% * var(--hv-font-scale))}
:where(body){background:var(--hv-bg);color:var(--hv-text);line-height:var(--hv-lh);letter-spacing:0}
:root[data-hv-reading=relaxed] :where(body){letter-spacing:.015em}
:where(a){color:var(--hv-primary)}
:where(:focus-visible){outline:3px solid var(--hv-focus);outline-offset:2px}
:root[data-hv-motion=reduce] *,:root[data-hv-motion=reduce] *::before,:root[data-hv-motion=reduce] *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}
`.replace(/\n/g, '').trim();

export const MAX_PROGRESS_BYTES = 64 * 1024;
export const CODE_LANGS = ['java', 'csharp'];
// A course or enrollment language as the lessons know it (anything else, or nothing, is Java).
export const normalizeCodeLang = (v) => (v === 'csharp' ? 'csharp' : 'java');
export const MIN_FRAME_HEIGHT = 200;
export const MAX_FRAME_HEIGHT = 40000;

// Runs inside the lesson. Exposes window.Hevanti = { progress.get/set, scrollTo(elOrY), viewportHeight, display, stageProgress,
// codeLang.get/set ('java' | 'csharp': the code language the app remembers for this user and course), done() (the lesson's
// ✓ on its last step: the app goes back to where the user came from) }.
// Stage lessons (<meta name="hevanti-stage" content="1">) keep the current step next to the lesson's own value:
// stored { __hvStage: 1, s: {step, seen}, v: <lesson value> }; Hevanti.progress still reads and writes only <lesson value>.
// --hv-vh (CSS var) = visible height available to the lesson: use it instead of 100vh (avoids height feedback loops).
const BRIDGE = `(function(){
var INIT=__INIT__,P=window.parent,STG=INIT.stage===true,raw=INIT.progress,progress=raw,sp=null,CL=INIT.codeLang==='csharp'?'csharp':'java';
if(STG&&raw&&typeof raw==='object'&&raw.__hvStage===1){progress=raw.v===undefined?null:raw.v;sp=raw.s===undefined?null:raw.s;}
function post(m){m.hevanti=1;m.token=INIT.token;P.postMessage(m,'*');}
function clone(v){return v===undefined?null:JSON.parse(JSON.stringify(v));}
function saveP(){post({type:'progress',value:STG?{__hvStage:1,s:sp,v:progress}:progress});}
function setVh(v){document.documentElement.style.setProperty('--hv-vh',v+'px');}
setVh(INIT.vh);
var FS={1:1,2:1.125,3:1.25,4:1.5},cur=null,subs=[];
function norm(v){v=v&&typeof v==='object'?v:{};var f=Number(v.font);return{theme:v.theme==='dark'?'dark':'light',font:FS[f]?f:1,contrast:v.contrast===true,soft:v.soft===true,reading:v.reading===true,motion:v.motion===true};}
function setA(r,n,on,val){if(on)r.setAttribute(n,val);else r.removeAttribute(n);}
function applyDisplay(v){var d=norm(v),r=document.documentElement;cur=d;r.setAttribute('data-hv-theme',d.theme);r.setAttribute('data-hv-font',String(d.font));setA(r,'data-hv-contrast',d.contrast,'high');setA(r,'data-hv-soft',d.soft,'on');setA(r,'data-hv-reading',d.reading,'relaxed');setA(r,'data-hv-motion',d.motion,'reduce');r.style.setProperty('--hv-font-scale',String(FS[d.font]));subs.forEach(function(f){try{f(clone(d));}catch(e){}});}
if(INIT.display)applyDisplay(INIT.display);
window.Hevanti=Object.freeze({version:1,
progress:Object.freeze({get:function(){return clone(progress);},set:function(v){progress=clone(v);saveP();}}),
stageProgress:STG?Object.freeze({get:function(){return clone(sp);},set:function(v){sp=clone(v);saveP();}}):null,
scrollTo:function(t){var y=typeof t==='number'?t:(t&&t.getBoundingClientRect?t.getBoundingClientRect().top+window.pageYOffset:0);post({type:'scroll',y:y});},
codeLang:Object.freeze({get:function(){return CL;},set:function(v){if(v!=='java'&&v!=='csharp'||v===CL)return;CL=v;post({type:'codeLang',value:v});}}),
done:function(){post({type:'done'});},
viewportHeight:function(){return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hv-vh'))||INIT.vh;},\ndisplay:Object.freeze({get:function(){return clone(cur);},onChange:function(f){if(typeof f==='function')subs.push(f);}})});
window.addEventListener('message',function(e){var d=e.data;if(!(e.source===P&&d&&d.hevanti===1&&d.token===INIT.token))return;if(d.type==='viewport'&&typeof d.vh==='number')setVh(d.vh);else if(d.type==='display'&&INIT.display)applyDisplay(d.value);});
document.addEventListener('copy',function(){try{var t=String(window.getSelection()||'');if(t)post({type:'copy',text:t.slice(0,20000)});}catch(x){}},true);
document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a');if(!a)return;e.preventDefault();var h=a.getAttribute('href');if(h&&h.charAt(0)==='#'&&h.length>1){var el=document.getElementById(decodeURIComponent(h.slice(1)));if(el)window.Hevanti.scrollTo(el);}},true);
var last=0,raf=0;function h(){var d=document.documentElement,b=document.body;return Math.ceil(Math.max(d.getBoundingClientRect().height,b?b.scrollHeight:0));}
function send(){raf=0;var v=h();if(Math.abs(v-last)>=2){last=v;post({type:'height',h:v});}}
function sched(){if(!raf)raf=requestAnimationFrame(send);}
function start(){if(typeof ResizeObserver==='function'){var ro=new ResizeObserver(sched);ro.observe(document.documentElement);if(document.body)ro.observe(document.body);}window.addEventListener('load',sched);new MutationObserver(sched).observe(document.documentElement,{childList:true,subtree:true,attributes:true,characterData:true});sched();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();`;

// JSON for an inline <script>: nothing in it can close the tag or break the parser.
export function safeJson(v) {
  return JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// bundleHtml: the stored, already-sanitised document. init: { token, progress, vh, display }.
export function buildSrcdoc(bundleHtml, init) {
  const parsed = new DOMParser().parseFromString(String(bundleHtml), 'text/html'); // inert: nothing runs here
  parsed.head.querySelectorAll('meta[http-equiv], base').forEach((n) => n.remove());
  const optIn = supportsDisplay(parsed);
  const stage = supportsStage(parsed);
  const own = Array.from(parsed.documentElement.attributes).filter((a) => !a.name.startsWith('data-hv-'));
  const shown = optIn ? displayAttrs(init.display) : {};
  const attrs = [...own.map((a) => [a.name, a.value]), ...Object.entries(shown)]
    .map(([n, v]) => ` ${n}="${esc(v)}"`).join('');
  const base = optIn ? `<style id="hv-display">${DISPLAY_CSS}</style>` : '';
  // Every lesson gets the app's Rubik and code font (lessonFonts.js), whether or not it opted in to display settings,
  // and the block colours of its code braces (stage/hv-braces.js; opt out with <html data-hv-braces="0">).
  const inject = `<meta http-equiv="Content-Security-Policy" content="${esc(CSP)}"><script>${BRIDGE.replace('__INIT__', safeJson({ ...init, stage, display: optIn ? normalizeDisplay(init.display) : null }))}</script>${stage ? `<script>${scriptSafe(STAGE_JS)}</script>` : ''}<script>${scriptSafe(BRACES_JS)}</script><style id="hv-fonts">${FONT_CSS}</style>${base}`;
  return `<!DOCTYPE html><html${attrs}><head>${inject}${parsed.head.innerHTML}</head>${parsed.body.outerHTML}</html>`;
}

// Validates a message coming from the lesson frame. Returns the data or null.
export function readFrameMessage(event, frameWindow, token) {
  if (!frameWindow || event.source !== frameWindow) return null;
  const d = event.data;
  if (!d || typeof d !== 'object' || d.hevanti !== 1 || d.token !== token) return null;
  if (d.type === 'height' && Number.isFinite(d.h)) {
    return { type: 'height', h: Math.min(MAX_FRAME_HEIGHT, Math.max(MIN_FRAME_HEIGHT, Math.round(d.h))) };
  }
  if (d.type === 'progress') {
    let s;
    try { s = JSON.stringify(d.value ?? null); } catch { return null; }
    if (s === undefined || s.length > MAX_PROGRESS_BYTES) return null;
    return { type: 'progress', value: d.value ?? null };
  }
  if (d.type === 'scroll' && Number.isFinite(d.y)) return { type: 'scroll', y: Math.max(0, d.y) };
  if (d.type === 'codeLang' && CODE_LANGS.includes(d.value)) return { type: 'codeLang', value: d.value };
  if (d.type === 'done') return { type: 'done' };
  // M18: what the student copied inside the lesson (only its fingerprint is kept, in this browser)
  if (d.type === 'copy' && typeof d.text === 'string' && d.text.length <= 20000) return { type: 'copy', text: d.text };
  return null;
}

export const newToken = () => {
  const a = new Uint8Array(16);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
};

// What the shell sends when the user's display settings change (only lessons that opted in react to it).
export const displayMessage = (token, display) => ({ hevanti: 1, token, type: 'display', value: normalizeDisplay(display) });
export const bridgeSource = (init) => BRIDGE.replace('__INIT__', safeJson(init));

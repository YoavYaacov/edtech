import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildSrcdoc, displayMessage, isStageLesson, newToken, normalizeCodeLang, readFrameMessage, SANDBOX } from './lessonSandbox';
import { useDisplayPrefs } from '../../lib/useDisplayPrefs';
import { resolveTheme } from '../../lib/displayPrefs';
import { readProgress, writeProgress } from './lessonProgress';
import styles from './lessons.module.css';
import { recordCopy } from '../../lib/copyPrints';

// The nearest ancestor that actually scrolls (the app shell's content area), else the window.
function scrollParent(el) {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

const MIN_STAGE = 320;
const STAGE_GAP = 4;
// Height that fills what is left of the screen below the frame's top, so the page itself does not scroll.
//   fill=true  (student): everything under the frame in its scroll area (paddings, borders, the phone's tab bar) is
//              kept on screen too.
//   fill=false (the upload preview, which sits inside a longer page): about one screen tall, above the phone's tab bar.
export function stageHeight(frame, fill) {
  const rootEl = frame.closest('[data-scroll-root]');
  const own = rootEl && /(auto|scroll)/.test(getComputedStyle(rootEl).overflowY) ? rootEl : null;
  const viewH = own ? own.clientHeight : (window.visualViewport?.height ?? window.innerHeight);
  // the phone's bottom tab bar covers the window: whatever sits under it is hidden (the arrows were, on phones)
  const tabs = own ? null : document.querySelector('[data-tabbar]');
  const tabsH = tabs && getComputedStyle(tabs).display !== 'none' ? tabs.getBoundingClientRect().height : 0;
  if (!fill) return Math.max(MIN_STAGE, Math.round(viewH - tabsH - 120));
  const top = own ? frame.getBoundingClientRect().top - own.getBoundingClientRect().top + own.scrollTop
    : frame.getBoundingClientRect().top + window.scrollY;
  let below = 0;
  for (let el = frame.parentElement; el && el !== own && el !== document.body; el = el.parentElement) {
    const cs = getComputedStyle(el);
    below += (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  }
  below += tabsH;
  return Math.max(MIN_STAGE, Math.floor(viewH - top - below - STAGE_GAP));
}

// Native-feeling lesson: borderless, no inner scrollbar. The frame grows to the lesson's content height, so the
// APP's own scroll is the only scroll. The lesson is sandboxed (scripts only, opaque origin, strict CSP) and talks
// to the shell only through the validated postMessage bridge.
//   html          stored, sanitised bundle
//   storageKey    local progress key (user + lesson + published version). null = no progress (previews)
//   fill          stage lessons only: fill the rest of the screen (the student's page) instead of a preview height
//   codeLang      'java' | 'csharp': the code language a bilingual lesson opens in (read once per load)
//   onCodeLang    (lang) => void: the user switched language inside the lesson (the page remembers it)
//   onDone        () => void: the user pressed the ✓ on the lesson's last step
// Stage lessons (<meta name="hevanti-stage" content="1">, "interactive TV") are the exception: the frame is sized to the
// screen, the lesson shows one step at a time inside it, and its height/scroll messages are ignored.
export default function LessonFrame({ html, storageKey = null, title, fill = false, codeLang = 'java', onCodeLang, onDone }) {
  const ref = useRef(null);
  const token = useMemo(() => newToken(), [html, storageKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [height, setHeight] = useState(null);
  const stage = useMemo(() => isStageLesson(html), [html]);
  const [stageH, setStageH] = useState(null);
  // The user's display settings reach lessons that opted in: initial values go into the document itself (no flash),
  // later changes through the validated bridge. They are NOT a dependency of srcDoc (a change must not reload the lesson).
  const { prefs } = useDisplayPrefs();
  const display = { theme: resolveTheme(prefs), font: prefs.font, contrast: prefs.contrast, soft: prefs.soft, reading: prefs.reading, motion: prefs.motion };
  const displayRef = useRef(display);
  displayRef.current = display;
  // the language and the callbacks are not dependencies of srcDoc either: the lesson owns the language once it is open
  const langRef = useRef(codeLang); langRef.current = codeLang;
  const cbRef = useRef({ onCodeLang, onDone }); cbRef.current = { onCodeLang, onDone };
  // progress is read ONCE per bundle/version: the frame owns it afterwards
  const srcDoc = useMemo(
    () => buildSrcdoc(html, { token, progress: storageKey ? readProgress(storageKey) : null, vh: window.innerHeight, display: displayRef.current, codeLang: normalizeCodeLang(langRef.current) }),
    [html, token, storageKey],
  );

  useEffect(() => {
    function onMessage(event) {
      const msg = readFrameMessage(event, ref.current?.contentWindow, token);
      if (!msg) return;
      if (msg.type === 'height') { if (!stage) setHeight(msg.h); }
      else if (msg.type === 'progress') { if (storageKey) writeProgress(storageKey, msg.value); }
      else if (msg.type === 'codeLang') cbRef.current.onCodeLang?.(msg.value);
      else if (msg.type === 'done') cbRef.current.onDone?.();
      else if (msg.type === 'copy') recordCopy(msg.text, 'lesson');
      else if (msg.type === 'scroll' && !stage) {
        const f = ref.current; if (!f) return;
        const sp = scrollParent(f);
        const frameTop = f.getBoundingClientRect().top;
        if (sp) sp.scrollTo({ top: sp.scrollTop + frameTop - sp.getBoundingClientRect().top + msg.y - 8, behavior: 'smooth' });
        else window.scrollTo({ top: window.scrollY + frameTop + msg.y - 8, behavior: 'smooth' });
      }
    }
    function onResize() {
      ref.current?.contentWindow?.postMessage({ hevanti: 1, token, type: 'viewport', vh: window.innerHeight }, '*');
    }
    window.addEventListener('message', onMessage);
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('resize', onResize); };
  }, [token, storageKey, stage]);

  useEffect(() => { setHeight(null); }, [srcDoc]);
  useLayoutEffect(() => {
    if (!stage) return undefined;
    let raf = 0;
    const measure = () => { raf = 0; if (ref.current) setStageH(stageHeight(ref.current, fill)); };
    const later = () => { if (!raf) raf = requestAnimationFrame(measure); };
    measure();
    window.addEventListener('resize', later);
    window.visualViewport?.addEventListener('resize', later);
    // the page above the frame (tabs, breadcrumb, banners) can still be settling: re-measure when it changes size
    const root = ref.current?.closest('[data-scroll-root]');
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(later) : null;
    if (ro) [root, root?.firstElementChild, document.body].forEach((el) => el && ro.observe(el));
    const timers = [250, 1000].map((ms) => setTimeout(later, ms));
    return () => {
      cancelAnimationFrame(raf); ro?.disconnect(); timers.forEach(clearTimeout);
      window.removeEventListener('resize', later); window.visualViewport?.removeEventListener('resize', later);
    };
  }, [stage, fill]);
  const displayKey = JSON.stringify(display);
  useEffect(() => {
    ref.current?.contentWindow?.postMessage(displayMessage(token, displayRef.current), '*');
  }, [displayKey, token]);

  return (
    <iframe ref={ref} className={styles.frame} title={title} sandbox={SANDBOX} srcDoc={srcDoc} scrolling="no"
      referrerPolicy="no-referrer" allow="" data-stage={stage ? '' : undefined}
      style={{ height: stage ? (stageH ?? Math.round(window.innerHeight * 0.75)) : (height ?? Math.round(window.innerHeight * 0.6)) }} />
  );
}

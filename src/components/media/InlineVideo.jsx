import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Play, X } from 'lucide-react';
import { useTooltip } from '../ui/Tooltip';
import { getScrollRoot } from '../../lib/scrollRoot';
import { EMBED_BLOCKED, EMBED_ORIGIN, embedUrl } from './youtube';
import { video as t } from '../../i18n/he';
import styles from './InlineVideo.module.css';

// A YouTube video plays in a frame that opens inside the page, right under its links (Yoav 23.12: "a frame that opens
// inside the existing window, not a pop-up"). One video per place; a second tap on the same link closes it.
// Opening: the frame unfolds (height), rises and fades in, its bar and buttons follow, a soft lavender placeholder with
// a pulsing play mark waits until YouTube has loaded and then the video fades in; the page scrolls so the whole frame
// is on screen. Closing folds it back. Reduced motion (system or the app's display settings) makes all of it instant.
// The phone's back button closes the video instead of leaving the page.
export const InlineVideoContext = createContext(null);
export const useInlineVideoSlot = () => useContext(InlineVideoContext);

const CLOSE_MS = 380; // a little longer than the fold, in case transitionend never comes

// state for one place that shows links (a card, the links list, a post): which video is open, and the context value
export function useInlineVideo() {
  const [current, setCurrent] = useState(null); // { video, title, href }
  const [closing, setClosing] = useState(false);
  const close = useCallback(() => setClosing(true), []);
  const finish = useCallback(() => { setCurrent(null); setClosing(false); }, []);
  const toggle = useCallback((item) => {
    if (current && current.href === item.href && !closing) { setClosing(true); return; }
    setClosing(false); setCurrent(item);
  }, [current, closing]);
  useBackToClose(Boolean(current) && !closing, close);
  const ctx = useMemo(() => ({ toggle, openHref: current && !closing ? current.href : null }), [toggle, current, closing]);
  return { current, closing, close, finish, ctx };
}

// Renders the frame for a place that uses useInlineVideo.
export function InlineVideoSlot({ player }) {
  if (!player.current) return null;
  return <InlinePlayer item={player.current} closing={player.closing} onClose={player.close} onClosed={player.finish} />;
}

// While open, a history entry of our own sits on top: "back" (Android, browser) pops it and closes the video.
// Closing another way takes that entry off again, so the next "back" goes where the user expects.
// The router's own state is kept on the entry, so the page itself does not change.
export function useBackToClose(open, onClose) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    const mark = `v${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    try { window.history.pushState({ ...(window.history.state ?? {}), hevantiVideo: mark }, ''); } catch { return undefined; }
    let popped = false;
    const onPop = () => { popped = true; closeRef.current(); };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (!popped && window.history.state?.hevantiVideo === mark) window.history.back();
    };
  }, [open]);
}

export function reducedMotion() {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.dataset.motion === 'reduce') return true;
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

// The part of the screen the page can really show: inside the scroll area, below the sticky top bar / demo banner and
// above the phone's bottom tab bar.
export function visibleBand() {
  let top = 0;
  let bottom = window.visualViewport?.height ?? window.innerHeight;
  const root = getScrollRoot();
  if (root) { const r = root.getBoundingClientRect(); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
  const covers = (el) => {
    const s = getComputedStyle(el); const r = el.getBoundingClientRect();
    return (s.position === 'sticky' || s.position === 'fixed') && s.display !== 'none' && r.height > 0 ? r : null;
  };
  document.querySelectorAll('[data-obstruct="top"]').forEach((el) => { const r = covers(el); if (r && r.top < top + 4) top = Math.max(top, r.bottom); });
  document.querySelectorAll('[data-tabbar], [data-obstruct="bottom"]').forEach((el) => { const r = covers(el); if (r && r.bottom > bottom - 4) bottom = Math.min(bottom, r.top); });
  return { top, bottom };
}

// How far to scroll so a box from `top` to `top + height` fits in the band (its top wins when it can't fit).
export function scrollDelta(top, height, band, gap = 12) {
  const room = band.bottom - band.top - 2 * gap;
  if (height > room) return top - (band.top + gap);
  if (top < band.top + gap) return top - (band.top + gap);
  const overflow = top + height - (band.bottom - gap);
  return overflow > 0 ? overflow : 0;
}

function bringIntoView(el, finalHeight) {
  if (!el || typeof window === 'undefined') return;
  const delta = scrollDelta(el.getBoundingClientRect().top, finalHeight, visibleBand());
  if (Math.abs(delta) < 2) return;
  const behavior = reducedMotion() ? 'auto' : 'smooth';
  const root = getScrollRoot();
  try {
    if (root) root.scrollBy({ top: delta, behavior });
    else window.scrollBy({ top: delta, behavior });
  } catch { /* old browsers */ }
}

export function InlinePlayer({ item, closing = false, onClose, onClosed }) {
  const { video, title } = item;
  const wrap = useRef(null);
  const inner = useRef(null);
  const frame = useRef(null);
  const [shown, setShown] = useState(false); // false on the first paint, so the unfolding can run
  const [loaded, setLoaded] = useState(false);
  const [blocked, setBlocked] = useState(false);

  // unfold after the first paint, and scroll at the same time to where the frame will be fully visible
  useEffect(() => {
    let a = 0; let b = 0;
    a = requestAnimationFrame(() => {
      b = requestAnimationFrame(() => {
        setShown(true);
        bringIntoView(wrap.current, inner.current?.scrollHeight ?? 0);
      });
    });
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); };
  }, []);
  // another video in the same place: new placeholder, and make sure it is in view
  const first = useRef(true);
  useEffect(() => {
    setLoaded(false); setBlocked(false);
    if (first.current) { first.current = false; return; }
    bringIntoView(wrap.current, inner.current?.scrollHeight ?? 0);
  }, [item.href]);

  // folding away: tell the owner when it is done (transitionend, or a timer as a safety net)
  useEffect(() => {
    if (!closing) return undefined;
    const done = setTimeout(onClosed, reducedMotion() ? 0 : CLOSE_MS);
    return () => clearTimeout(done);
  }, [closing, onClosed]);

  // the player reports errors by postMessage once we say we are listening
  useEffect(() => {
    function onMessage(e) {
      if (e.origin !== EMBED_ORIGIN || e.source !== frame.current?.contentWindow) return;
      let data = e.data;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return; } }
      if (data?.event === 'onError' && EMBED_BLOCKED.has(Number(data.info))) setBlocked(true);
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  const onLoad = () => {
    setLoaded(true);
    try { frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), EMBED_ORIGIN); } catch { /* ignore */ }
  };

  const openTip = useTooltip(t.openYouTube);
  const closeTip = useTooltip(t.close, { rest: { onClick: onClose } });
  const state = closing ? 'closing' : shown ? 'open' : 'start';

  return (
    <div ref={wrap} className={styles.reveal} data-state={state}
      onTransitionEnd={(e) => { if (closing && e.target === wrap.current && e.propertyName === 'grid-template-rows') onClosed(); }}>
      <div ref={inner} className={styles.clip}>
        <div className={styles.player} role="region" aria-label={title || t.openYouTube}>
          <div className={styles.bar}>
            <span className={styles.title} dir="auto">{title}</span>
            <a className={`${styles.icon} ${styles.pop1}`} href={video.watchUrl} target="_blank" rel="noopener noreferrer" aria-label={t.openYouTube} {...openTip.triggerProps}>
              <ExternalLink size={18} aria-hidden="true" />{openTip.node}
            </a>
            <button type="button" className={`${styles.close} ${styles.pop2}`} aria-label={t.close} {...closeTip.triggerProps}>
              <X size={20} strokeWidth={2.5} aria-hidden="true" />{closeTip.node}
            </button>
          </div>
          {blocked ? (
            <div className={styles.blocked}>
              <p>{t.blocked}</p>
              <a className={styles.openBtn} href={video.watchUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={18} aria-hidden="true" />{t.openYouTube}
              </a>
            </div>
          ) : (
            <div className={styles.frame} data-vertical={video.vertical ? '' : undefined} data-loaded={loaded ? '' : undefined}>
              <div className={styles.placeholder} aria-hidden="true"><span className={styles.playMark}><Play size={28} /></span></div>
              <iframe key={item.href} ref={frame} src={embedUrl(video)} title={title || 'YouTube'} onLoad={onLoad}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share" allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

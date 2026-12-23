import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { useTooltip } from '../ui/Tooltip';
import { EMBED_BLOCKED, EMBED_ORIGIN, embedUrl } from './youtube';
import { video as t } from '../../i18n/he';
import styles from './InlineVideo.module.css';

// A YouTube video plays in a frame that opens inside the page, right under its links (Yoav 23.12: "a frame that opens
// inside the existing window, not a pop-up"). One video per place; a second tap on the same link closes it.
// The phone's back button closes the video instead of leaving the page.
export const InlineVideoContext = createContext(null);
export const useInlineVideoSlot = () => useContext(InlineVideoContext);

// state for one place that shows links (a card, the links list, a post): which video is open, and the context value
export function useInlineVideo() {
  const [current, setCurrent] = useState(null); // { video, title, href }
  const close = useCallback(() => setCurrent(null), []);
  const toggle = useCallback((item) => setCurrent((c) => (c && c.href === item.href ? null : item)), []);
  useBackToClose(Boolean(current), close);
  const ctx = useMemo(() => ({ toggle, openHref: current?.href ?? null }), [toggle, current]);
  return { current, close, ctx };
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

export function InlinePlayer({ item, onClose }) {
  const { video, title } = item;
  const box = useRef(null);
  const frame = useRef(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => { setBlocked(false); }, [item.href]);
  useEffect(() => {
    try { box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { /* old browsers */ }
  }, [item.href]);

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
  const listen = () => {
    try { frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), EMBED_ORIGIN); } catch { /* ignore */ }
  };

  const openTip = useTooltip(t.openYouTube);
  const closeTip = useTooltip(t.close, { rest: { onClick: onClose } });

  return (
    <div ref={box} className={styles.player} role="region" aria-label={title || t.openYouTube}>
      <div className={styles.bar}>
        <span className={styles.title} dir="auto">{title}</span>
        <a className={styles.icon} href={video.watchUrl} target="_blank" rel="noopener noreferrer" aria-label={t.openYouTube} {...openTip.triggerProps}>
          <ExternalLink size={18} aria-hidden="true" />{openTip.node}
        </a>
        <button type="button" className={styles.close} aria-label={t.close} {...closeTip.triggerProps}>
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
        <div className={styles.frame} data-vertical={video.vertical ? '' : undefined}>
          <iframe key={item.href} ref={frame} src={embedUrl(video)} title={title || 'YouTube'} onLoad={listen}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share" allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin" />
        </div>
      )}
    </div>
  );
}

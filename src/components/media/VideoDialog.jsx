import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, X } from 'lucide-react';
import { useTooltip } from '../ui/Tooltip';
import { EMBED_BLOCKED, EMBED_ORIGIN, embedUrl } from './youtube';
import { video as t } from '../../i18n/he';
import styles from './VideoDialog.module.css';

// A YouTube video played in a window inside the app (Yoav 23.12), so a student never leaves הבנתי.
// Native modal <dialog>: Esc, focus trap and backdrop for free. On a phone it fills the screen with the red X (as the chat).
// The "open in YouTube" icon is always there; when the owner blocked playing the video on other sites, the player says so
// and a clear button opens it in YouTube instead.
export default function VideoDialog({ video, title, onClose }) {
  const ref = useRef(null);
  const frame = useRef(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) { try { d.showModal(); } catch { d.setAttribute('open', ''); } }
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden'; // the page behind must not scroll on a phone
    return () => { root.style.overflow = before; if (d?.open) d.close(); };
  }, []);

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

  // the window is portalled, but React still bubbles its events to the link's rows and cards: they stop here
  return createPortal(
    <dialog ref={ref} className={styles.dialog} aria-label={title || t.openYouTube}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <div className={styles.bar}>
        <h2 className={styles.title} dir="auto">{title}</h2>
        <a className={styles.icon} href={video.watchUrl} target="_blank" rel="noopener noreferrer" aria-label={t.openYouTube} {...openTip.triggerProps}>
          <ExternalLink size={20} aria-hidden="true" />{openTip.node}
        </a>
        <button type="button" className={styles.close} aria-label={t.close} {...closeTip.triggerProps}>
          <X size={22} strokeWidth={2.5} aria-hidden="true" />{closeTip.node}
        </button>
      </div>
      <div className={styles.stage}>
        {blocked ? (
          <div className={styles.blocked}>
            <p>{t.blocked}</p>
            <a className={styles.openBtn} href={video.watchUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={18} aria-hidden="true" />{t.openYouTube}
            </a>
          </div>
        ) : (
          <div className={styles.frame} data-vertical={video.vertical ? '' : undefined}>
            <iframe ref={frame} src={embedUrl(video)} title={title || 'YouTube'} onLoad={listen}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share" allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin" />
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

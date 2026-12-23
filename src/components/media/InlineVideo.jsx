import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CirclePlay, ExternalLink, Play, X } from 'lucide-react';
import { useTooltip } from '../ui/Tooltip';
import { getScrollRoot } from '../../lib/scrollRoot';
import { EMBED_BLOCKED, EMBED_ORIGIN, embedUrl, parseYouTube } from './youtube';
import { video as t } from '../../i18n/he';
import styles from './InlineVideo.module.css';

// YouTube videos play inside the page (Yoav 23.12): "the rounded link itself opens and grows into the window, with one title".
//  * In the links card the link's own pill grows into the player panel (VideoChipItem): its shape stretches to the full
//    width, its title slides to the panel's corner, the frame unfolds under it, the other links glide to their new places.
//    Closing reverses it: the frame folds, the panel shrinks back around the title, and the pill glides home.
//  * On the links screen the row itself becomes the panel (tools in the row, frame right under it).
//  * In a post or a chat message the frame opens under the text (the title is already the link in the text).
// Smoothness: only cheap properties move (transform, opacity, an absolutely placed background shape, one grid row);
// YouTube's player is created only after the opening has finished, so loading it never stutters the motion.
// Reduced motion (system or the app's display settings): everything is instant. The phone's back button closes the video.
export const InlineVideoContext = createContext(null);
export const useInlineVideoSlot = () => useContext(InlineVideoContext);

const OPEN_MS = 560;
const FOLD_MS = 340;
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EASE_IN_OUT = 'cubic-bezier(0.4, 0, 0.2, 1)';

export function reducedMotion() {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.dataset.motion === 'reduce') return true;
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}
const canAnimate = (el) => Boolean(el && typeof el.animate === 'function' && !reducedMotion());

// state for one place that shows links (a card, the links list, a post): which video is open, and the context value.
// listRef (optional): the list whose items glide to their new places when a link grows or shrinks.
export function useInlineVideo() {
  const [current, setCurrent] = useState(null); // { video, title, href }
  const [closing, setClosing] = useState(false);
  const listRef = useRef(null);
  const snapRef = useRef(null);
  const homeRef = useRef(null); // where the panel's title was when it closed: the pill glides home from there
  const snapshot = useCallback(() => {
    const ul = listRef.current;
    snapRef.current = ul ? new Map([...ul.children].map((el) => [el, el.getBoundingClientRect()])) : null;
  }, []);
  const close = useCallback(() => setClosing(true), []);
  const finish = useCallback(() => { snapshot(); setCurrent(null); setClosing(false); }, [snapshot]);
  const toggle = useCallback((item) => {
    if (current && current.href === item.href && !closing) { setClosing(true); return; }
    snapshot(); setClosing(false); setCurrent(item);
  }, [current, closing, snapshot]);
  useBackToClose(Boolean(current) && !closing, close);

  // the other links glide from where they were to where they are now (FLIP); the growing link animates itself
  useLayoutEffect(() => {
    const before = snapRef.current; snapRef.current = null;
    if (!before) return;
    for (const [el, r] of before) {
      if (!el.isConnected || el.dataset.morph != null || !canAnimate(el)) continue;
      const now = el.getBoundingClientRect();
      const dx = r.left - now.left; const dy = r.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 420, easing: EASE_OUT });
    }
  }, [current?.href, closing]);

  const ctx = useMemo(() => ({ toggle, openHref: current && !closing ? current.href : null }), [toggle, current, closing]);
  return { current, closing, close, finish, toggle, ctx, listRef, snapRef, homeRef };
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

// scrolls so that a box (its top now, its height once open) ends up fully on screen
export function bringIntoView(top, finalHeight) {
  if (typeof window === 'undefined') return;
  const delta = scrollDelta(top, finalHeight, visibleBand());
  if (Math.abs(delta) < 2) return;
  const behavior = reducedMotion() ? 'auto' : 'smooth';
  const root = getScrollRoot();
  try { (root ?? window).scrollBy({ top: delta, behavior }); } catch { /* old browsers */ }
}

// "open in YouTube" + the red X
export function VideoTools({ video, onClose, className = '' }) {
  const openTip = useTooltip(t.openYouTube);
  const closeTip = useTooltip(t.close, { rest: { onClick: onClose } });
  return (
    <span className={`${styles.tools} ${className}`}>
      <a className={styles.icon} href={video.watchUrl} target="_blank" rel="noopener noreferrer" aria-label={t.openYouTube} {...openTip.triggerProps}>
        <ExternalLink size={18} aria-hidden="true" />{openTip.node}
      </a>
      <button type="button" className={styles.close} aria-label={t.close} {...closeTip.triggerProps}>
        <X size={20} strokeWidth={2.5} aria-hidden="true" />{closeTip.node}
      </button>
    </span>
  );
}

// The unfolding frame: grid row 0fr → 1fr; the lavender placeholder holds the place, the YouTube player is created
// after the opening so it can't stutter it, then fades in. `state`: start | open | closing.
export function VideoFrame({ video, title, state, onFolded }) {
  const frame = useRef(null);
  const wrap = useRef(null);
  const [src, setSrc] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const url = useMemo(() => embedUrl(video), [video]);

  useEffect(() => {
    setLoaded(false); setBlocked(false); setSrc(null);
    const id = setTimeout(() => setSrc(url), reducedMotion() ? 0 : OPEN_MS);
    return () => clearTimeout(id);
  }, [url]);

  // folding away: tell the owner when it is done (transitionend, or a timer as a safety net)
  useEffect(() => {
    if (state !== 'closing') return undefined;
    const id = setTimeout(() => onFolded?.(), reducedMotion() ? 0 : FOLD_MS + 40);
    return () => clearTimeout(id);
  }, [state, onFolded]);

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

  return (
    <div ref={wrap} className={styles.reveal} data-state={state}>
      <div className={styles.clip}>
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
            {src && (
              <iframe key={src} ref={frame} src={src} title={title || 'YouTube'} onLoad={onLoad}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share" allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin" />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// start → open one frame after mounting, so the CSS transitions run
function useShown() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let a = 0; let b = 0;
    a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setShown(true)); });
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); };
  }, []);
  return shown;
}

// the frame's height once open: the width it has × its aspect ratio (a Short: its fixed height)
function finalFrameHeight(el, vertical) {
  if (!el) return 0;
  if (vertical) return Math.min(window.innerHeight * 0.7, 560);
  return el.getBoundingClientRect().width * (9 / 16);
}

// A frame with its own tools bar (posts, chat): the title is the link in the text, so the bar has the tools only.
export function InlineVideoSlot({ player, bare = false }) {
  const item = player.current;
  if (!item) return null;
  return <SlotPlayer key={item.href} item={item} bare={bare} closing={player.closing} onClose={player.close} onClosed={player.finish} />;
}
function SlotPlayer({ item, bare, closing, onClose, onClosed }) {
  const box = useRef(null);
  const shown = useShown();
  const state = closing ? 'closing' : shown ? 'open' : 'start';
  useEffect(() => {
    if (!shown || !box.current) return;
    const r = box.current.getBoundingClientRect();
    bringIntoView(r.top, r.height + finalFrameHeight(box.current, item.video.vertical) + 8);
  }, [shown, item.video.vertical]);
  return (
    <div ref={box} className={`${styles.slot} ${bare ? styles.slotBare : ''}`} data-state={state} role="region" aria-label={item.title || t.openYouTube}>
      <div className={styles.slotBar}><VideoTools video={item.video} onClose={onClose} className={styles.toolsIn} /></div>
      <VideoFrame video={item.video} title={item.title} state={state} onFolded={onClosed} />
    </div>
  );
}

// Links card: a YouTube link as a pill that grows into the player panel. Other links stay ordinary chips.
export function VideoChipItem({ link, player, chipClassName, chipIcon }) {
  const video = useMemo(() => parseYouTube(link.url), [link.url]);
  const isCurrent = player.current?.href === link.url;
  if (!video) return null;
  const item = { video, title: link.title, href: link.url };
  if (!isCurrent) return <VideoPill item={item} player={player} chipClassName={chipClassName} chipIcon={chipIcon} />;
  return <VideoPanel item={item} player={player} chipClassName={chipClassName} chipIcon={chipIcon} />;
}

function VideoPill({ item, player, chipClassName, chipIcon }) {
  const a = useRef(null);
  // coming home after the panel closed: glide from where the panel's title was
  useLayoutEffect(() => {
    const home = player.homeRef.current;
    if (!home || home.href !== item.href) return;
    player.homeRef.current = null;
    const now = a.current.getBoundingClientRect();
    if (canAnimate(a.current)) {
      a.current.animate([{ transform: `translate(${home.rect.left - now.left}px, ${home.rect.top - now.top}px)` }, { transform: 'none' }],
        { duration: 420, easing: EASE_OUT });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <li data-href={item.href}>
      <a ref={a} className={chipClassName} href={item.href} target="_blank" rel="noopener noreferrer" aria-expanded={false}
        onClick={(e) => { if (plainClick(e)) { e.preventDefault(); player.toggle(item); } }}>
        {chipIcon ?? <CirclePlay size={13} aria-hidden="true" />}{item.title}
      </a>
    </li>
  );
}

const plainClick = (e) => !(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);

function VideoPanel({ item, player, chipClassName, chipIcon }) {
  const li = useRef(null);
  const shape = useRef(null);
  const head = useRef(null);
  const linkRef = useRef(null);
  const shown = useShown();
  const [folding, setFolding] = useState(false);
  const state = player.closing ? 'closing' : shown ? 'open' : 'start';

  // grow: the shape starts exactly where the pill was and stretches to the panel; the title glides to the corner
  useLayoutEffect(() => {
    const el = li.current;
    // the pill was a different <li> a moment ago; find its old box by the link's address
    const old = [...(player.snapRef.current?.entries() ?? [])].find(([node]) => node.dataset?.href === item.href)?.[1];
    const now = el.getBoundingClientRect();
    if (old && canAnimate(shape.current)) {
      const inset = { top: old.top - now.top, left: old.left - now.left, right: now.right - old.right, bottom: now.bottom - old.bottom };
      const from = { top: `${inset.top}px`, left: `${inset.left}px`, right: `${inset.right}px`, bottom: `${inset.bottom}px`, borderRadius: '999px' };
      shape.current.animate([from, { top: '0px', left: '0px', right: '0px', bottom: '0px', borderRadius: '16px' }], { duration: OPEN_MS, easing: EASE_OUT });
      const lr = linkRef.current.getBoundingClientRect();
      linkRef.current.animate([{ transform: `translate(${old.left - lr.left}px, ${old.top - lr.top}px)` }, { transform: 'none' }], { duration: OPEN_MS, easing: EASE_OUT });
    }
    // scroll so the whole panel will be on screen once open, in step with the opening
    bringIntoView(now.top, (head.current?.offsetHeight ?? 44) + finalFrameHeight(head.current, item.video.vertical) + 20);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // shrink: once the frame has folded, the shape closes in around the title, then the pill goes home (finish → FLIP)
  const onFolded = useCallback(() => {
    if (folding) return;
    setFolding(true);
    const el = li.current; const s = shape.current; const l = linkRef.current;
    const goHome = () => { if (l) player.homeRef.current = { href: item.href, rect: l.getBoundingClientRect() }; player.finish(); };
    if (!canAnimate(s) || !el || !l) { goHome(); return; }
    const box = el.getBoundingClientRect(); const lr = l.getBoundingClientRect();
    const to = { top: `${lr.top - box.top}px`, left: `${lr.left - box.left}px`, right: `${box.right - lr.right}px`, bottom: `${box.bottom - lr.bottom}px`, borderRadius: '999px' };
    const anim = s.animate([{ top: '0px', left: '0px', right: '0px', bottom: '0px', borderRadius: '16px' }, to], { duration: 260, easing: EASE_IN_OUT, fill: 'forwards' });
    anim.onfinish = goHome;
  }, [folding, player, item.href]);

  return (
    <li ref={li} className={styles.panel} data-state={state} data-morph="" data-href={item.href} role="region" aria-label={item.title}>
      <span ref={shape} className={styles.shape} aria-hidden="true" />
      <div ref={head} className={styles.panelHead}>
        <a ref={linkRef} className={`${chipClassName} ${styles.panelLink}`} href={item.href} target="_blank" rel="noopener noreferrer"
          aria-expanded={state !== 'closing'}
          onClick={(e) => { if (plainClick(e)) { e.preventDefault(); player.toggle(item); } }}>
          {chipIcon ?? <CirclePlay size={13} aria-hidden="true" />}{item.title}
        </a>
        <VideoTools video={item.video} onClose={player.close} className={styles.toolsIn} />
      </div>
      <VideoFrame video={item.video} title={item.title} state={state} onFolded={onFolded} />
    </li>
  );
}

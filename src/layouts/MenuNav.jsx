import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, matchPath, useLocation } from 'react-router-dom';
import { Ellipsis } from 'lucide-react';
import { useTooltip } from '../components/ui/Tooltip';
import { useClickOutside } from '../lib/useClickOutside';
import { nav as navText } from '../i18n/he';
import { preloadPath } from '../routes/lazyPages';
import styles from './AppShell.module.css';

// Which menu item is active: the one the user just pressed (immediately, before the screen has even loaded), otherwise
// the one matching the address. `pending` is cleared as soon as the address changes (or after a short safety timeout
// in case the navigation was cancelled).
export function useActiveTo(items) {
  const { pathname } = useLocation();
  const [pending, setPending] = useState(null);
  useEffect(() => { setPending(null); }, [pathname]);
  useEffect(() => {
    if (!pending) return undefined;
    const h = setTimeout(() => setPending(null), 4000); // never leave a stale highlight if the navigation did not happen
    return () => clearTimeout(h);
  }, [pending]);
  const current = items.find((i) => matchPath({ path: i.to, end: i.end ?? false }, pathname))?.to ?? null;
  return { activeTo: pending ?? current, press: (to) => setPending(to) };
}

// Bottom bar: at most 5 slots. With more than 5 destinations the items marked `primary` (max 4) stay, and the rest sit
// behind "more" (which shows as active when one of them is the current screen).
export function splitForTabs(items) {
  if (items.length <= 5) return { shown: items, more: [] };
  const shown = items.filter((i) => i.primary).slice(0, 4);
  return { shown, more: items.filter((i) => !shown.includes(i)) };
}

// The area's colour: set on the element as --h, with "hued" to derive the pastel scale (see tokens.css).
export const hueStyle = (hue) => (hue == null ? undefined : { '--h': hue });

function SideItem({ item, isActive, collapsed, itemClass, activeClass, press }) {
  const { to, label, icon: Icon, end, hue } = item;
  const tip = useTooltip(label, { disabled: !collapsed });
  return (
    <NavLink to={to} end={end} data-active={isActive} aria-label={collapsed ? label : undefined}
      className={`hued ${itemClass} ${isActive ? activeClass : ''}`} style={hueStyle(hue)}
      {...tip.triggerProps}
      onPointerDown={(e) => { if (e.button === 0) press(to); }} onClick={(e) => { tip.triggerProps.onClick(e); press(to); }}
      onPointerEnter={() => preloadPath(to)}>
      <span className={styles.navIcon} aria-hidden="true"><Icon size={18} /></span>
      <span className={collapsed ? styles.labelHidden : undefined}>{label}</span>
      {tip.node}
    </NavLink>
  );
}

// One sliding marker behind the active item (a segmented-control feel): it moves on the very frame of the press,
// follows rapid presses by retargeting (CSS transition, no queue), and never remounts with the page.
// variant="side": desktop sidebar (can be `collapsed` to icons). variant="tab": mobile bottom bar (max 5 slots + "more").
// onTabClick(to): the phone bar's own slide (useTabPager); returns true when it took over the navigation.
export default function MenuNav({ items, activeTo, press, variant, label, itemClass, activeClass, collapsed = false, onTabClick }) {
  const navRef = useRef(null); const [box, setBox] = useState(null); const [ready, setReady] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false); const moreRef = useRef(null);
  const { shown, more } = variant === 'tab' ? splitForTabs(items) : { shown: items, more: [] };
  const moreActive = more.some((i) => i.to === activeTo);
  const activeHue = items.find((i) => i.to === activeTo)?.hue;
  const measure = () => {
    const nav = navRef.current; const el = nav?.querySelector('[data-active="true"]');
    if (!nav || !el) { setBox(null); return; }
    setBox({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
  };
  useLayoutEffect(() => { measure(); }, [activeTo, items.length, collapsed]);
  useEffect(() => { const r = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(r); }, []);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !navRef.current) return undefined;
    const ro = new ResizeObserver(measure); ro.observe(navRef.current);
    return () => ro.disconnect();
  }, []);
  const { pathname } = useLocation();
  useEffect(() => { setMoreOpen(false); }, [pathname]); // not activeTo: that changes on pointerdown, which would remove the link before its click
  useClickOutside(moreRef, () => setMoreOpen(false), moreOpen);

  return (
    <nav ref={navRef} aria-label={label} data-tabbar={variant === 'tab' ? '' : undefined} data-vt-part={variant === 'tab' ? 'tabbar' : undefined} className={variant === 'tab' ? styles.tabbar : `${styles.nav} ${collapsed ? styles.navCollapsed : ''}`}>
      {box && <span aria-hidden="true" className={`hued ${styles.marker} ${ready ? styles.markerReady : ''}`}
        style={{ ...hueStyle(activeHue), width: box.w, height: box.h, transform: `translate(${box.x}px, ${box.y}px)` }} />}
      {variant === 'side' && shown.map((it) => (
        <SideItem key={it.to} item={it} isActive={it.to === activeTo} collapsed={collapsed} itemClass={itemClass} activeClass={activeClass} press={press} />
      ))}
      {variant === 'tab' && shown.map(({ to, label: text, icon: Icon, end, hue }) => {
        const isActive = to === activeTo;
        return (
          <NavLink key={to} to={to} end={end} data-active={isActive} className={`hued ${itemClass} ${isActive ? activeClass : ''}`} style={hueStyle(hue)}
            onPointerDown={(e) => { if (e.button === 0) press(to); }} onPointerEnter={() => preloadPath(to)} onFocus={() => preloadPath(to)}
            onClick={(e) => {
              press(to);
              if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              if (onTabClick?.(to)) e.preventDefault();
            }}>
            <span className={styles.tabIcon} aria-hidden="true"><Icon size={20} /></span><span>{text}</span>
          </NavLink>
        );
      })}
      {more.length > 0 && (
        <div ref={moreRef} className={styles.moreWrap}>
          <button type="button" data-active={moreActive} aria-expanded={moreOpen} aria-haspopup="true"
            className={`${itemClass} ${styles.moreBtn} ${moreActive ? activeClass : ''}`} onClick={() => setMoreOpen((o) => !o)}>
            <span className={styles.tabIcon} aria-hidden="true"><Ellipsis size={20} /></span><span>{navText.more}</span>
          </button>
          {moreOpen && (
            <ul className={`${styles.moreSheet} motion-pop-in`}>
              {more.map(({ to, label: text, icon: Icon, end, hue }) => (
                <li key={to}>
                  <NavLink to={to} end={end} className={`hued ${styles.moreItem} ${to === activeTo ? styles.moreItemActive : ''}`} style={hueStyle(hue)}
                    onPointerDown={(e) => { if (e.button === 0) press(to); }} onClick={() => { press(to); setMoreOpen(false); }} onPointerEnter={() => preloadPath(to)}>
                    <span className={styles.navIcon} aria-hidden="true"><Icon size={18} /></span><span>{text}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </nav>
  );
}

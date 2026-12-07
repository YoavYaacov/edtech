import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, matchPath, useLocation } from 'react-router-dom';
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

// A single sliding marker behind the active item (a segmented-control feel): it moves on the very frame of the press,
// follows rapid presses by retargeting (CSS transition, no queue), and never remounts with the page.
export default function MenuNav({ items, activeTo, press, variant, label, itemClass, activeClass }) {
  const navRef = useRef(null); const [box, setBox] = useState(null); const [ready, setReady] = useState(false);
  const measure = () => {
    const nav = navRef.current; const el = nav?.querySelector('[data-active="true"]');
    if (!nav || !el) { setBox(null); return; }
    setBox({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
  };
  useLayoutEffect(() => { measure(); }, [activeTo, items.length]);
  useEffect(() => { const r = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(r); }, []);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !navRef.current) return undefined;
    const ro = new ResizeObserver(measure); ro.observe(navRef.current);
    return () => ro.disconnect();
  }, []);
  // the mobile bar scrolls sideways: keep the active tab in view
  useEffect(() => { if (variant === 'tab') navRef.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' }); }, [activeTo, variant]);

  return (
    <nav ref={navRef} aria-label={label} className={variant === 'tab' ? styles.tabbar : styles.nav}>
      {box && <span aria-hidden="true" className={`${styles.marker} ${ready ? styles.markerReady : ''}`}
        style={{ width: box.w, height: box.h, transform: `translate(${box.x}px, ${box.y}px)` }} />}
      {items.map(({ to, label: text, icon: Icon, end }) => {
        const isActive = to === activeTo;
        return (
          <NavLink key={to} to={to} end={end} data-active={isActive}
            className={`${itemClass} ${isActive ? activeClass : ''}`}
            onPointerDown={(e) => { if (e.button === 0) press(to); }} onClick={() => press(to)}
            onPointerEnter={() => preloadPath(to)} onFocus={() => preloadPath(to)}>
            <Icon size={variant === 'tab' ? 22 : 20} aria-hidden="true" />
            <span>{text}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}

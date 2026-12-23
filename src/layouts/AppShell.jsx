import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, PanelRightClose, PanelRightOpen } from 'lucide-react';
import DisplaySettings from '../components/ui/DisplaySettings';
import { ToastHost } from '../components/ui/Toast';
import Logo from '../components/brand/Logo';
import symbolUrl from '../assets/brand/hevanti-symbol-tight.svg';
import IconButton from '../components/ui/IconButton';
import ErrorBoundary from '../components/ui/ErrorBoundary';
import NotificationBell from '../features/notifications/NotificationBell';
import { useNotificationCenter } from '../features/notifications/useNotificationCenter';
import ChatButton from '../features/chat/ChatButton';
import { useChatUnread } from '../features/chat/useChatUnread';
import { useAuth } from '../features/auth/AuthProvider';
import { nav, roles } from '../i18n/he';
import MenuNav, { hueStyle, splitForTabs, useActiveTo } from './MenuNav';
import { useTabPager } from './useTabPager';
import TabGhost, { TabPane } from './TabGhost';
import { isCommittingTransition, reducedMotion, registerAreas, skipNextTransition, takeFallbackPlan } from '../lib/pageTransitions';
import { AreaContext } from './AreaContext';
import { preloadMenuScreens } from '../routes/lazyPages';
import styles from './AppShell.module.css';

// items: [{ to, label, icon, end? }]
// chat: whether the chat icon shows (a student sees it only once a course is picked: before that the chat can't open).
const CHAT_PATH = /^\/(teacher|student)\/chat(\/|$)/;
const PHONE = '(max-width: 800px)';
function usePhone() {
  const [m, setM] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.(PHONE).matches));
  useEffect(() => {
    const q = window.matchMedia?.(PHONE); if (!q?.addEventListener) return undefined;
    const on = () => setM(q.matches); q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return m;
}

// prepare: the bottom-bar destinations' real screens may be prepared in advance for the phone slide (a student needs an
// active course first, see StudentLayout). Items with `page` (the screen component) can be prepared.
export default function AppShell({ items, top = null, outlet = null, chat = true, chatClasses = null, prepare = true }) {
  const { profile, signOut } = useAuth();
  const { pathname } = useLocation();
  const { activeTo, press } = useActiveTo(items);
  // Desktop sidebar: expanded (labels) or collapsed (icons + tooltips). A device preference, kept in localStorage.
  const [collapsed, setCollapsedState] = useState(() => { try { return localStorage.getItem('hevanti.sidebar') === 'collapsed'; } catch { return false; } });
  const setCollapsed = useCallback((v) => { setCollapsedState(v); try { localStorage.setItem('hevanti.sidebar', v ? 'collapsed' : 'open'); } catch { /* ignore */ } }, []);
  useEffect(() => { preloadMenuScreens(); }, []);
  // Screen changes are animated by the animated router (lib/pageTransitions.js): a sideways slide between menu
  // destinations, push / pop inside an area, a class-page card that grows into its own screen. It needs the menu order.
  useLayoutEffect(() => { registerAreas(items); }, [items]);
  const contentRef = useRef(null); const mainRef = useRef(null); const first = useRef(true); const prevPath = useRef(pathname);
  // Browsers without View Transitions: a short entry of the new screen only, in the same direction (opacity/transform,
  // on the live element, never hiding the content). Inside a view transition nothing runs here: both screens are
  // animated from snapshots. Not into, out of or within the chat: on a phone the chat is a fixed full-screen layer inside
  // this content, and a transform on an ancestor would make it jump for the length of the animation.
  useLayoutEffect(() => {
    const was = prevPath.current; prevPath.current = pathname;
    const plan = takeFallbackPlan();
    if (first.current) { first.current = false; return; }
    if (arriving.current) { const { withPane } = arriving.current; arriving.current = null; pager.reset({ keepPane: withPane }); return; } // the pager already slid the screens
    const el = contentRef.current;
    if (!el?.animate || isCommittingTransition() || reducedMotion()) return;
    if (CHAT_PATH.test(pathname) || CHAT_PATH.test(was)) return;
    el.getAnimations?.().forEach((a) => a.cancel());
    const from = { 'tab-r': 'translateX(-48px)', 'tab-l': 'translateX(48px)', fwd: 'translateX(-28px)', back: 'translateX(28px)' }[plan ? (plan.dir ? `${plan.type}-${plan.dir}` : plan.type) : ''] ?? 'translateY(4px)';
    el.animate([{ opacity: plan ? 0.4 : 0.86, transform: from }, { opacity: 1, transform: 'none' }], { duration: plan ? 240 : 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [pathname]);
  // Phone: the bottom-bar destinations slide like phone screens, with the finger or on a tap (useTabPager.js).
  const navigate = useNavigate();
  const tabs = useMemo(() => (items.length > 1 ? splitForTabs(items).shown : []), [items]);
  const ghostRef = useRef(null); const ghostSet = useRef(null); const arriving = useRef(null);
  // The neighbours' real screens, prepared once the user has settled on a destination's main screen (after a moment,
  // in idle time, so preparing never competes with the arrival). `covering`: the screen that just slid in and covers
  // its page until that page has loaded under it.
  const phone = usePhone();
  const tabIndex = tabs.findIndex((x) => x.to === pathname);
  const [prepared, setPrepared] = useState(null);
  const [covering, setCovering] = useState(null);
  useEffect(() => {
    setPrepared(null);
    if (!phone || !prepare || tabIndex < 0 || reducedMotion()) return undefined;
    let idle = 0;
    const t = setTimeout(() => {
      const run = () => setPrepared(pathname);
      idle = typeof requestIdleCallback === 'function' ? requestIdleCallback(run, { timeout: 1500 }) : setTimeout(run, 0);
    }, 700);
    return () => { clearTimeout(t); if (idle && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle); };
  }, [pathname, phone, prepare, tabIndex]);
  const panes = useMemo(() => {
    const list = prepared === pathname && tabIndex >= 0 ? [tabs[tabIndex - 1], tabs[tabIndex + 1]] : [];
    const cov = covering ? tabs.find((x) => x.to === covering) : null;
    return [...list, cov].filter((x, i, a) => x?.page && a.indexOf(x) === i);
  }, [prepared, pathname, tabIndex, tabs, covering]);
  const paneEls = useRef(new Map());
  const paneFor = (to) => {
    const el = paneEls.current.get(to);
    return el && !el.querySelector('[data-pane-pending]') ? el : null;
  };
  // after a slide onto a prepared screen: it covers the page until the page has loaded (and its own entry has played),
  // at most 1.5s, or at once when the user touches or scrolls
  useEffect(() => {
    if (!covering) return undefined;
    const t0 = Date.now(); let timer = 0;
    const done = () => setCovering(null);
    const check = () => {
      const busy = document.querySelector('[data-scroll-root] [data-loading], [data-scroll-root] [aria-busy="true"]');
      if (Date.now() - t0 > 1500 || (!busy && Date.now() - t0 > 320)) done(); else timer = setTimeout(check, 50);
    };
    timer = setTimeout(check, 50);
    window.addEventListener('touchstart', done, { passive: true, once: true });
    window.addEventListener('scroll', done, { passive: true, once: true });
    return () => { clearTimeout(timer); window.removeEventListener('touchstart', done); window.removeEventListener('scroll', done); };
  }, [covering]);
  const pager = useTabPager({ mainRef, contentRef, ghostRef, items, tabs, pathname, paneFor,
    showGhost: (item) => ghostSet.current?.(item),
    arrive: (to, withPane) => {
      arriving.current = { withPane };
      if (withPane) setCovering(to);
      press(to); skipNextTransition(); navigate(to);
    } });
  // Fetched once here (not inside NotificationBell): both the desktop
  // sidebar and the mobile topbar below always mount — only one is
  // CSS-hidden per viewport — so fetching per-bell would double every request.
  const notif = useNotificationCenter(profile.role);
  const chatUnread = useChatUnread(chatClasses);
  const activeItem = items.find((i) => i.to === activeTo) ?? null;
  const area = activeItem ? { icon: activeItem.icon, hue: activeItem.hue } : null;
  const bellProps = { role: profile.role, items: notif.items,
    loading: notif.loading, error: notif.error, onRetry: notif.reload, onMarkRead: notif.markRead };

  return (
    <div className={`${styles.shell} ${collapsed ? styles.shellCollapsed : ''}`}>
      <aside data-vt-part="sidebar" className={`${styles.sidebar} ${collapsed ? styles.sidebarCollapsed : ''}`}>
        <div className={styles.brandRow}>
          <div className={styles.brand}><Link to={items[0].to} className={styles.homeLink} aria-label={items[0].label} title={items[0].label}>
            {collapsed ? <img src={symbolUrl} alt="" aria-hidden="true" className={styles.miniLogo} draggable="false" /> : <Logo size="sm" />}
          </Link></div>
          <div className={styles.brandActions}><DisplaySettings />{chat && <ChatButton role={profile.role} count={chatUnread} />}<NotificationBell {...bellProps} /></div>
        </div>
        <MenuNav items={items} activeTo={activeTo} press={press} variant="side" collapsed={collapsed} label={nav.mainNav} itemClass={styles.navItem} activeClass={styles.active} />
        <div className={styles.user}>
          {!collapsed && (
            <div className={styles.userText}>
              <span className={styles.userName}>{profile.full_name || '—'}</span>
              <span className={styles.userRole}>{roles[profile.role]}</span>
            </div>
          )}
          <IconButton icon={collapsed ? PanelRightOpen : PanelRightClose} label={collapsed ? nav.expand : nav.collapse} variant="ghost"
            aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)} />
        </div>
        {/* sign-out is its own, last row: red, with text, never next to a neutral control */}
        <button type="button" className={`${styles.signOut} ${collapsed ? styles.signOutIcon : ''}`} onClick={signOut}
          aria-label={nav.signOut} title={collapsed ? nav.signOut : undefined}>
          <LogOut size={18} aria-hidden="true" />{!collapsed && nav.signOut}
        </button>
      </aside>

      <header className={styles.topbar} data-obstruct="top" data-vt-part="topbar">
        <Link to={items[0].to} className={styles.homeLink} aria-label={items[0].label} title={items[0].label}><Logo size="sm" /></Link>
        <div className={styles.topbarActions}>
          <DisplaySettings className={styles.touchTrigger} />
          {chat && <ChatButton role={profile.role} count={chatUnread} />}
          <NotificationBell {...bellProps} />
          <button type="button" className={styles.iconButton} onClick={signOut}
            aria-label={nav.signOut} title={nav.signOut}>
            <LogOut size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main ref={mainRef} className={`hued ${styles.main}`} style={hueStyle(area?.hue)} data-scroll-root="">
        {top}
        <div ref={contentRef} className={styles.content}>
          <AreaContext.Provider value={area}>
            <ErrorBoundary resetKey={pathname}>
              <Suspense fallback={<div className={styles.pending} aria-busy="true" />}>{outlet ?? <Outlet />}</Suspense>
            </ErrorBoundary>
          </AreaContext.Provider>
        </div>
      </main>
      <ToastHost />

      <TabGhost ref={ghostRef} bind={ghostSet} />
      {panes.map((it) => {
        const i = tabs.indexOf(it);
        return <TabPane key={it.to} item={it} side={i === tabIndex ? 0 : i > tabIndex ? -1 : 1}
          ref={(el) => { if (el) paneEls.current.set(it.to, el); else paneEls.current.delete(it.to); }} />;
      })}
      {items.length > 1 && <MenuNav items={items} activeTo={activeTo} press={press} variant="tab" label={nav.mainNav} itemClass={styles.tab} activeClass={styles.tabActive}
        onTabClick={pager.go} />}
    </div>
  );
}

import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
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
import MenuNav, { hueStyle, useActiveTo } from './MenuNav';
import { AreaContext } from './AreaContext';
import { preloadMenuScreens } from '../routes/lazyPages';
import styles from './AppShell.module.css';

// items: [{ to, label, icon, end? }]
// chat: whether the chat icon shows (a student sees it only once a course is picked: before that the chat can't open).
const CHAT_PATH = /^\/(teacher|student)\/chat(\/|$)/;

export default function AppShell({ items, top = null, outlet = null, chat = true, chatClasses = null }) {
  const { profile, signOut } = useAuth();
  const { pathname } = useLocation();
  const { activeTo, press } = useActiveTo(items);
  // Desktop sidebar: expanded (labels) or collapsed (icons + tooltips). A device preference, kept in localStorage.
  const [collapsed, setCollapsedState] = useState(() => { try { return localStorage.getItem('hevanti.sidebar') === 'collapsed'; } catch { return false; } });
  const setCollapsed = useCallback((v) => { setCollapsedState(v); try { localStorage.setItem('hevanti.sidebar', v ? 'collapsed' : 'open'); } catch { /* ignore */ } }, []);
  useEffect(() => { preloadMenuScreens(); }, []);
  // A short, subtle entry for the new screen (opacity/transform only, 150ms). It never hides the content: it starts almost
  // opaque, runs on the live element (no remount, no fade-out first) and is skipped under reduced motion.
  // Not into, out of or within the chat: on a phone the chat is a fixed full-screen layer inside this content, and a
  // transform on an ancestor makes it position against the content box for those 150ms, so the whole chat would drop
  // below the top bar (and the demo banner) and jump back. The chat has its own entry and slides.
  const contentRef = useRef(null); const first = useRef(true); const prevPath = useRef(pathname);
  useLayoutEffect(() => {
    const was = prevPath.current; prevPath.current = pathname;
    if (first.current) { first.current = false; return; }
    if (CHAT_PATH.test(pathname) || CHAT_PATH.test(was)) return;
    const el = contentRef.current;
    const reduce = document.documentElement.dataset.motion === 'reduce' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !el?.animate) return;
    el.getAnimations?.().forEach((a) => a.cancel());
    el.animate([{ opacity: 0.86, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [pathname]);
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
      <aside className={`${styles.sidebar} ${collapsed ? styles.sidebarCollapsed : ''}`}>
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

      <header className={styles.topbar} data-obstruct="top">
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

      <main className={`hued ${styles.main}`} style={hueStyle(area?.hue)} data-scroll-root="">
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

      {items.length > 1 && <MenuNav items={items} activeTo={activeTo} press={press} variant="tab" label={nav.mainNav} itemClass={styles.tab} activeClass={styles.tabActive} />}
    </div>
  );
}

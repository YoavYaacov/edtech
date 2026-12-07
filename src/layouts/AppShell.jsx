import { Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import DisplaySettings from '../components/ui/DisplaySettings';
import { ToastHost } from '../components/ui/Toast';
import Logo from '../components/brand/Logo';
import NotificationBell from '../features/notifications/NotificationBell';
import { useNotificationCenter } from '../features/notifications/useNotificationCenter';
import { useAuth } from '../features/auth/AuthProvider';
import { nav, roles } from '../i18n/he';
import MenuNav, { useActiveTo } from './MenuNav';
import { preloadMenuScreens } from '../routes/lazyPages';
import styles from './AppShell.module.css';

// items: [{ to, label, icon, end? }]
export default function AppShell({ items, top = null, outlet = null }) {
  const { profile, signOut } = useAuth();
  const { pathname } = useLocation();
  const { activeTo, press } = useActiveTo(items);
  useEffect(() => { preloadMenuScreens(); }, []);
  // A short, subtle entry for the new screen (opacity/transform only, 150ms). It never hides the content: it starts almost
  // opaque, runs on the live element (no remount, no fade-out first) and is skipped under reduced motion.
  const contentRef = useRef(null); const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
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
  const bellProps = { role: profile.role, items: notif.items,
    loading: notif.loading, error: notif.error, onRetry: notif.reload, onMarkRead: notif.markRead };

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <div className={styles.brandRow}>
          <div className={styles.brand}><Link to={items[0].to} className={styles.homeLink} aria-label={items[0].label} title={items[0].label}><Logo /></Link></div>
          <div className={styles.brandActions}><DisplaySettings /><NotificationBell {...bellProps} /></div>
        </div>
        <MenuNav items={items} activeTo={activeTo} press={press} variant="side" label={nav.mainNav} itemClass={styles.navItem} activeClass={styles.active} />
        <div className={styles.user}>
          <div className={styles.userText}>
            <span className={styles.userName}>{profile.full_name || '—'}</span>
            <span className={styles.userRole}>{roles[profile.role]}</span>
          </div>
          <button type="button" className={styles.iconButton} onClick={signOut}
            aria-label={nav.signOut} title={nav.signOut}>
            <LogOut size={20} aria-hidden="true" />
          </button>
        </div>
      </aside>

      <header className={styles.topbar}>
        <Link to={items[0].to} className={styles.homeLink} aria-label={items[0].label} title={items[0].label}><Logo size="sm" /></Link>
        <div className={styles.topbarActions}>
          <DisplaySettings className={styles.touchTrigger} />
          <NotificationBell {...bellProps} />
          <button type="button" className={styles.iconButton} onClick={signOut}
            aria-label={nav.signOut} title={nav.signOut}>
            <LogOut size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className={styles.main}>
        {top}
        <div ref={contentRef} className={styles.content}>
          <Suspense fallback={<div className={styles.pending} aria-busy="true" />}>{outlet ?? <Outlet />}</Suspense>
        </div>
      </main>
      <ToastHost />

      {items.length > 1 && <MenuNav items={items} activeTo={activeTo} press={press} variant="tab" label={nav.mainNav} itemClass={styles.tab} activeClass={styles.tabActive} />}
    </div>
  );
}

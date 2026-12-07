import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import DisplaySettings from '../components/ui/DisplaySettings';
import { ToastHost } from '../components/ui/Toast';
import Logo from '../components/brand/Logo';
import NotificationBell from '../features/notifications/NotificationBell';
import { useNotificationCenter } from '../features/notifications/useNotificationCenter';
import { useAuth } from '../features/auth/AuthProvider';
import { nav, roles } from '../i18n/he';
import styles from './AppShell.module.css';

// items: [{ to, label, icon, end? }]
export default function AppShell({ items, top = null, outlet = null }) {
  const { profile, signOut } = useAuth();
  const { pathname } = useLocation();
  // the mobile tab bar scrolls sideways when it has more tabs than fit: keep the current one in view
  useEffect(() => {
    document.querySelector(`.${styles.tabActive}`)?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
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
        <nav aria-label={nav.mainNav} className={styles.nav}>
          {items.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`}>
              <Icon size={20} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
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
        <div key={pathname} className={`${styles.content} motion-page-in`}>{outlet ?? <Outlet />}</div>
      </main>
      <ToastHost />

      {items.length > 1 && (
        <nav aria-label={nav.mainNav} className={styles.tabbar}>
          {items.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => `${styles.tab} ${isActive ? styles.tabActive : ''}`}>
              <Icon size={22} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}

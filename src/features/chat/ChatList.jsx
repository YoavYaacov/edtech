import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Search, UsersRound } from 'lucide-react';
import HueAvatar, { hueFor } from '../../components/ui/HueAvatar';
import { ErrorState } from '../../components/ui/States';
import { chat as t, common, formatTime } from '../../i18n/he';
import { chatKey, visibleChats } from './chatModel';
import { convLinkProps } from './chatNav';
import styles from './chat.module.css';

const shortWhen = (iso) => {
  const d = new Date(iso); const now = new Date();
  if (d.toDateString() === now.toDateString()) return formatTime(iso);
  return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' }).format(d);
};

// The conversations: class chats (a people icon in the class's colour) and personal chats (the person's initials).
// Each row is tinted in its own colour on hover and when open. The rows rise in one after another the first time only.
export default function ChatList({ chats, error, onRetry, role, base, activeId }) {
  const [query, setQuery] = useState('');
  // a conversation opens above the list; from an open one it takes its place (Back never walks through conversations)
  const linkProps = convLinkProps(useLocation());
  const rows = useMemo(() => visibleChats(chats ?? [], query), [chats, query]);
  const many = (chats?.length ?? 0) > 6;
  const ready = chats !== null;
  const [stagger, setStagger] = useState(true);
  useEffect(() => { if (!ready) return undefined; const id = setTimeout(() => setStagger(false), 700); return () => clearTimeout(id); }, [ready]);

  return (
    <nav className={styles.list} aria-label={t.listLabel}>
      {(role === 'teacher' || many || query) && (
        <label className={styles.search}>
          <Search size={16} aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search} aria-label={t.search} />
        </label>
      )}
      {chats === null && !error && <ListSkeleton />}
      {chats === null && error && <ErrorState message={t.failed} onRetry={onRetry} />}
      {chats !== null && (
        rows.length === 0
          ? <p className={styles.listEmpty}>{query ? t.noMatch : role === 'teacher' ? t.noChats : t.noChatsStudent}</p>
          : (
            <ul className={`${styles.rows} ${stagger ? 'motion-stagger' : ''}`}>
              {rows.map((c) => {
                const to = c.thread_id ? `${base}/${c.thread_id}` : `${base}?${c.kind === 'class' ? 'class' : 'person'}=${c.class_id ?? c.person_id}`;
                const active = activeId && c.thread_id === activeId;
                return (
                  <li key={chatKey(c)}>
                    <Link to={to} {...linkProps} className={`hued ${styles.row} ${active ? styles.rowActive : ''}`} aria-current={active ? 'page' : undefined}
                      style={{ '--h': hueFor(c.kind === 'class' ? c.class_id : c.person_id) }}>
                      {c.kind === 'class'
                        ? <HueAvatar seed={c.class_id} icon={UsersRound} shape="tile" size={38} />
                        : <HueAvatar seed={c.person_id} name={c.title} size={38} />}
                      <span className={styles.rowText}>
                        <span className={styles.rowTop}>
                          <span className={styles.rowTitle}>{c.title}</span>
                          {c.last_at && <span className={styles.rowWhen}>{shortWhen(c.last_at)}</span>}
                        </span>
                        <span className={styles.rowBottom}>
                          <span className={styles.rowPreview}>
                            {c.last_body ? c.last_body.replace(/\s+/g, ' ') : c.kind === 'class' ? `${t.classChat}${c.course_title ? ` · ${c.course_title}` : ''}` : t.personalChat}
                          </span>
                          {c.unread > 0 && <span className={styles.unread} aria-label={t.unread(c.unread)}>{c.unread > 99 ? '99+' : c.unread}</span>}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )
      )}
      {chats !== null && role === 'teacher' && !query && rows.length < (chats?.length ?? 0) && <p className={styles.listHint}>{t.searchHintTeacher}</p>}
    </nav>
  );
}

// While the list loads: a few quiet placeholder rows in the list's own shape (not a spinner over the whole chat).
function ListSkeleton() {
  return (
    <div className={styles.skelList} role="status" aria-label={common.loading}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={styles.skelRow}>
          <span className={`${styles.skel} ${styles.skelDot}`} />
          <span className={styles.skelLines}><span className={styles.skel} style={{ width: `${55 + ((i * 17) % 30)}%` }} /><span className={styles.skel} style={{ width: `${35 + ((i * 23) % 40)}%` }} /></span>
        </div>
      ))}
    </div>
  );
}

import { Link, useLocation } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { useTooltip } from '../../components/ui/Tooltip';
import { chat as t } from '../../i18n/he';
import styles from '../notifications/notifications.module.css';

// The chat icon next to the bell, with the number of unread messages. Opens the chat screen of the user's area.
export default function ChatButton({ role, count }) {
  const { pathname } = useLocation();
  const to = `/${role === 'teacher' ? 'teacher' : 'student'}/chat`;
  const label = count > 0 ? t.openWithCount(count) : t.open;
  const tip = useTooltip(t.open, {});
  const here = pathname.startsWith(to);
  return (
    <Link to={to} state={here ? undefined : { chatFrom: pathname }} className={styles.bellButton} aria-label={label} aria-current={here ? 'page' : undefined} {...tip.triggerProps}>
      <MessageCircle size={20} aria-hidden="true" />
      {count > 0 && <span className={styles.badge} aria-hidden="true">{count > 99 ? '99+' : count}</span>}
      {tip.node}
    </Link>
  );
}

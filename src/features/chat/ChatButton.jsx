import { Link, useLocation, useNavigate } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { useTooltip } from '../../components/ui/Tooltip';
import { chat as t } from '../../i18n/he';
import { backToList, isConvPath } from './chatNav';
import styles from '../notifications/notifications.module.css';

// The chat icon next to the bell, with the number of unread messages. Opens the chat screen of the user's area, above
// the screen it was pressed on (Back from the chat's list returns there). Inside the chat it goes to the list the way
// the back arrow does, so it never adds a step to the history.
export default function ChatButton({ role, count }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { pathname } = location;
  const to = `/${role === 'teacher' ? 'teacher' : 'student'}/chat`;
  const label = count > 0 ? t.openWithCount(count) : t.open;
  const tip = useTooltip(t.open, {});
  const here = pathname.startsWith(to);
  const onClick = here ? (e) => { e.preventDefault(); if (isConvPath(pathname)) backToList(navigate, location, to); } : undefined;
  return (
    <Link to={to} state={here ? undefined : { chatFrom: pathname, chatOut: 1 }} onClick={onClick} className={styles.bellButton} aria-label={label} aria-current={here ? 'page' : undefined} {...tip.triggerProps}>
      <MessageCircle size={20} aria-hidden="true" />
      {count > 0 && <span className={styles.badge} aria-hidden="true">{count > 99 ? '99+' : count}</span>}
      {tip.node}
    </Link>
  );
}

import { Link } from 'react-router-dom';
import { CalendarClock, CircleCheck, ClipboardList, ListChecks, Megaphone, Pin, TriangleAlert } from 'lucide-react';
import Collapsible from '../../components/ui/Collapsible';
import { Card } from './ClassCards';
import { Meta } from './ClassAssignments';
import { isNewPost } from './classOverview';
import { classEnv as t, formatDate } from '../../i18n/he';
import styles from './classPage.module.css';

const PREVIEW = 3;
const shortDate = (iso) => new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' }).format(new Date(iso));

// One of the student's own assignments: title, then icons whose meaning is in the tooltip (long press on phones).
export function MyAssignmentRow({ a }) {
  return (
    <li className={`${styles.row} ${a.late ? styles.rowLate : ''}`}>
      <Link className={styles.rowTitle} to={`/student/assignments/${a.id}`}>{a.title}</Link>
      {a.late && <Meta icon={TriangleAlert} tone="warn" label={t.late} />}
      {a.due_at && <Meta icon={CalendarClock} label={t.due(formatDate(a.due_at))}>{shortDate(a.due_at)}</Meta>}
      {a.done
        ? <Meta icon={CircleCheck} tone="ok" label={t.myDone} />
        : a.total > 0 && <Meta icon={ListChecks} label={t.myProgress(a.submitted, a.total)}>{`${a.submitted}/${a.total}`}</Meta>}
    </li>
  );
}

export function MyAssignmentsCard({ base, rows, loading }) {
  const list = rows?.active ?? [];
  const open = list.filter((a) => !a.done).length;
  return (
    <Card icon={ClipboardList} hue={185} title={t.cards.assignments} count={open || null} href={`${base}/assignments`} loading={loading}>
      {list.length === 0 ? <p className={styles.quiet}>{t.noMyAssignments}</p> : (
        <ul className={styles.rows}>{list.slice(0, PREVIEW).map((a) => <MyAssignmentRow key={a.id} a={a} />)}</ul>
      )}
      {list.length > PREVIEW && <Link className={styles.more} to={`${base}/assignments`}>{t.moreAssignments(list.length - PREVIEW)}</Link>}
    </Card>
  );
}

// Board preview for a student: no "new post" button; posts published since the last visit get a dot.
// Reading the preview does not mark anything as seen; opening the board does.
export function MyBoardCard({ base, posts, seen, loading }) {
  return (
    <Card icon={Megaphone} hue={24} title={t.cards.board} href={`${base}/board`} loading={loading}>
      {!posts?.length ? <p className={styles.quiet}>{t.noBoard}</p> : (
        <ul className={styles.rows}>
          {posts.map((p) => (
            <li key={p.id} className={styles.row}>
              {isNewPost(p, seen) && <span className={styles.newDot} role="img" aria-label={t.newPostShort} />}
              {p.pinned && <Pin size={14} aria-label={t.pinnedShort} className={styles.pin} />}
              <Link className={`${styles.rowTitle} ${styles.clamp}`} to={`${base}/board`}>{p.line}</Link>
              <span className={styles.date}>{shortDate(p.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// Full view of the student's assignments in this subject: open ones first, closed ones folded below.
export function MyAssignments({ classId, rows }) {
  if (!rows.active.length && !rows.closed.length) return <p className={styles.quiet}>{t.noMyAssignmentsAtAll}</p>;
  return (
    <div className={styles.stack}>
      {rows.active.length ? <ul className={styles.rows}>{rows.active.map((a) => <MyAssignmentRow key={a.id} a={a} />)}</ul>
        : <p className={styles.quiet}>{t.noMyAssignments}</p>}
      {rows.closed.length > 0 && (
        <Collapsible variant="plain" title={t.closedAssignments} meta={rows.closed.length} defaultOpen={false} storageKey={`my-closed:${classId}`}>
          <ul className={styles.rows}>{rows.closed.map((a) => <MyAssignmentRow key={a.id} a={a} />)}</ul>
        </Collapsible>
      )}
    </div>
  );
}

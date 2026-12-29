import { Link } from 'react-router-dom';
import { CalendarClock, CircleCheck, ClipboardList, ListChecks, Megaphone, TriangleAlert } from 'lucide-react';
import Collapsible from '../../components/ui/Collapsible';
import { Card, PostPreview } from './ClassCards';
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

// The same on the class page card: a pill in the card's colour, like the links (Yoav 28.12).
export function MyAssignmentPill({ a }) {
  return (
    <li className={`${styles.chip} ${styles.pillRow} ${a.late ? styles.rowLate : ''}`}>
      <Link className={`${styles.rowTitle} ${styles.pillLink}`} to={`/student/assignments/${a.id}`}>{a.title}</Link>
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
        <ul className={styles.chips}>
          {list.slice(0, PREVIEW).map((a) => <MyAssignmentPill key={a.id} a={a} />)}
          {list.length > PREVIEW && <li><Link className={styles.chipMore} to={`${base}/assignments`}>{t.andMore(list.length - PREVIEW)}</Link></li>}
        </ul>
      )}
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
          {posts.map((p) => <PostPreview key={p.id} post={p} isNew={isNewPost(p, seen)} />)}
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
      {rows.active.length ? <ul className={`${styles.rows} motion-stagger`}>{rows.active.map((a) => <MyAssignmentRow key={a.id} a={a} />)}</ul>
        : <p className={styles.quiet}>{t.noMyAssignments}</p>}
      {rows.closed.length > 0 && (
        <Collapsible variant="plain" title={t.closedAssignments} meta={rows.closed.length} defaultOpen={false} storageKey={`my-closed:${classId}`}>
          <ul className={styles.rows}>{rows.closed.map((a) => <MyAssignmentRow key={a.id} a={a} />)}</ul>
        </Collapsible>
      )}
    </div>
  );
}

import { Link } from 'react-router-dom';
import { CalendarClock, TriangleAlert, Users } from 'lucide-react';
import Collapsible from '../../components/ui/Collapsible';
import { useTooltip } from '../../components/ui/Tooltip';
import { classEnv as t, formatDate } from '../../i18n/he';
import styles from './classPage.module.css';

// A small icon+value whose meaning is in the tooltip and the accessible name (no words on screen).
export function Meta({ icon: Icon, label, children, tone }) {
  const tip = useTooltip(label);
  return (
    <span className={styles.meta} data-tone={tone} tabIndex={0} aria-label={label} role="img" {...tip.triggerProps}>
      <Icon size={15} aria-hidden="true" />{children != null && <span aria-hidden="true">{children}</span>}{tip.node}
    </span>
  );
}

const shortDate = (iso) => new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' }).format(new Date(iso));

export function AssignmentRow({ a }) {
  return (
    <li className={`${styles.row} ${a.late ? styles.rowLate : ''}`}>
      <Link className={styles.rowTitle} to={`/teacher/assignments/${a.id}`}>{a.title}</Link>
      {a.late && <Meta icon={TriangleAlert} tone="warn" label={t.late} />}
      {a.due_at && <Meta icon={CalendarClock} label={t.due(formatDate(a.due_at))}>{shortDate(a.due_at)}</Meta>}
      {a.submitted != null
        ? <Meta icon={Users} label={t.submitted(a.submitted, a.total)}>{`${a.submitted}/${a.total}`}</Meta>
        : <Meta icon={Users} label={t.recipients(a.total)}>{a.total}</Meta>}
    </li>
  );
}

// The class page card shows each assignment as a pill in the card's colour, like the links (Yoav 28.12).
// The title is the link (its area covers the whole pill); the small icons keep their tooltips.
export function AssignmentPill({ a }) {
  return (
    <li className={`${styles.chip} ${styles.pillRow} ${a.late ? styles.rowLate : ''}`}>
      <Link className={`${styles.rowTitle} ${styles.pillLink}`} to={`/teacher/assignments/${a.id}`}>{a.title}</Link>
      {a.late && <Meta icon={TriangleAlert} tone="warn" label={t.late} />}
      {a.due_at && <Meta icon={CalendarClock} label={t.due(formatDate(a.due_at))}>{shortDate(a.due_at)}</Meta>}
      {a.submitted != null
        ? <Meta icon={Users} label={t.submitted(a.submitted, a.total)}>{`${a.submitted}/${a.total}`}</Meta>
        : <Meta icon={Users} label={t.recipients(a.total)}>{a.total}</Meta>}
    </li>
  );
}

// Full view: active assignments first (late ones on top), closed ones folded below.
export default function ClassAssignments({ classId, rows }) {
  if (!rows.active.length && !rows.closed.length) return <p className={styles.quiet}>{t.noClassAssignments}</p>;
  return (
    <div className={styles.stack}>
      {rows.active.length ? <ul className={styles.rows}>{rows.active.map((a) => <AssignmentRow key={a.id} a={a} />)}</ul>
        : <p className={styles.quiet}>{t.noActive}</p>}
      {rows.closed.length > 0 && (
        <Collapsible variant="plain" title={t.closedAssignments} meta={rows.closed.length} defaultOpen={false} storageKey={`class-closed:${classId}`}>
          <ul className={styles.rows}>{rows.closed.map((a) => <AssignmentRow key={a.id} a={a} />)}</ul>
        </Collapsible>
      )}
    </div>
  );
}

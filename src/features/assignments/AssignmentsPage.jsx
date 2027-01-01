import { useMemo, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { CalendarClock, ChevronLeft, ClipboardList, ListChecks, Lock, PencilLine, Plus, Send, Users } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Button from '../../components/ui/Button';
import CourseGroups from '../../components/ui/CourseGroups';
import CourseChips, { ALL, readCourseChoice, saveCourseChoice } from '../../components/ui/CourseChips';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useTooltip } from '../../components/ui/Tooltip';
import { fetchAssignments } from './assignmentsApi';
import { courseLanguageList, fetchCourses } from '../content/contentApi';
import { useAsync } from '../../lib/useAsync';
import { assignmentLabels as AL, assignments as t, errors, formatDateTime, languages as langNames } from '../../i18n/he';
import styles from './assignments.module.css';

export const statusTone = { draft: 'butter', published: 'mint', closed: 'neutral' };

const NEW = '/teacher/assignments/new';
// the course chosen at the top of the list, remembered on this device between visits (1.1.2027)
export const COURSE_CHOICE_KEY = 'hevanti:teacher-assignments:course';

export default function AssignmentsPage() {
  const list = useAsync(() => fetchAssignments(), []);
  const coursesQ = useAsync(() => fetchCourses(), []);
  const [searchParams] = useSearchParams();

  const courses = (coursesQ.data ?? []).filter((c) => !c.is_archived);
  const ready = list.status === 'ready' && coursesQ.status === 'ready';
  const all = list.data ?? [];
  const showChips = ready && courses.length >= 2;
  const counts = useMemo(() => {
    const m = new Map();
    for (const a of all) if (a.course?.id) m.set(a.course.id, (m.get(a.course.id) ?? 0) + 1);
    return m;
  }, [all]);
  // first visit: the course of the newest assignment (the list comes newest first), so the screen opens on one course
  const [picked, setPicked] = useState(null);
  const chosen = !showChips ? ALL
    : picked ?? readCourseChoice(COURSE_CHOICE_KEY, courses.map((c) => c.id),
      courses.some((c) => c.id === all[0]?.course?.id) ? all[0].course.id : ALL);
  const pick = (v) => { setPicked(v); saveCourseChoice(COURSE_CHOICE_KEY, v); };
  const shown = chosen === ALL ? all : all.filter((a) => a.course?.id === chosen);
  const chosenCourse = courses.find((c) => c.id === chosen);

  // Old links (?new=1, with course / student) open the one assignment form, keeping what they prefilled.
  if (searchParams.get('new') === '1') {
    const keep = new URLSearchParams();
    for (const k of ['course', 'class', 'student']) if (searchParams.get(k)) keep.set(k, searchParams.get(k));
    const q = keep.toString();
    return <Navigate to={q ? `${NEW}?${q}` : NEW} replace />;
  }

  const newTo = chosenCourse ? `${NEW}?course=${chosenCourse.id}` : NEW;
  const newButton = <Button icon={Plus} to={newTo}>{t.newAssignment}</Button>;

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} actions={courses.length > 0 && newButton} />

      {(list.status === 'loading' || coursesQ.status === 'loading') && <LoadingState />}
      {(list.status === 'error' || coursesQ.status === 'error') && <ErrorState message={errors.generic} onRetry={list.reload} />}
      {showChips && (
        <CourseChips label={t.courseChoice} allLabel={t.allCourses} courses={courses} counts={counts} total={all.length}
          value={chosen} onChange={pick} countLabel={t.factAssignments} />
      )}
      {ready && all.length === 0 && (
        <EmptyState icon={ClipboardList} title={t.emptyTitle} body={courses.length ? t.emptyBody : t.needCourse}
          action={courses.length > 0 && newButton} />
      )}
      {ready && all.length > 0 && shown.length === 0 && (
        <EmptyState icon={ClipboardList} title={t.emptyCourseTitle} body={chosenCourse?.title} action={newButton} />
      )}
      {ready && shown.length > 0 && (
        <CourseGroups items={shown} getId={(a) => a.course?.id} getTitle={(a) => a.course?.title}
          scope="teacher-assignments" enabled={courses.length >= 2}>
          {(items) => (
          <ul key={chosen} className={`${styles.list} motion-stagger`}>
            {items.map((a) => <AssignmentListRow key={a.id} a={a} />)}
          </ul>
          )}
        </CourseGroups>
      )}
    </>
  );
}

const STATUS_ICON = { draft: PencilLine, published: Send, closed: Lock };
const shortDate = (iso) => {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' }).format(d);
  return d.getHours() === 23 && d.getMinutes() === 59 ? date : `${date} ${new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit' }).format(d)}`;
};

// An icon with a short value; the full meaning is in a tooltip (hover / long-press) and in hidden text,
// so the row's link reads in full to a screen reader without words on screen. Not focusable itself:
// it sits inside the row's link.
function Fact({ icon: Icon, label, tone, children }) {
  const tip = useTooltip(label);
  return (
    <span className={styles.fact} data-tone={tone} {...tip.triggerProps}>
      <Icon size={15} aria-hidden="true" />
      {children != null && <span aria-hidden="true">{children}</span>}
      <span className="visually-hidden">{label}</span>
      {tip.node}
    </span>
  );
}

export function AssignmentListRow({ a }) {
  const StatusIcon = STATUS_ICON[a.status] ?? PencilLine;
  const status = AL.status[a.status] ?? a.status;
  const statusTip = useTooltip(status);
  const q = a.assignment_questions?.[0]?.count ?? 0;
  const s = a.assignment_students?.[0]?.count ?? 0;
  const multiLang = courseLanguageList(a.course).length > 1 && a.programming_language;
  return (
    <li>
      <Link to={`/teacher/assignments/${a.id}`} className={styles.row} data-status={a.status}>
        <span className={styles.statusIcon} data-status={a.status} {...statusTip.triggerProps}>
          <StatusIcon size={16} aria-hidden="true" />
          <span className="visually-hidden">{status}</span>
          {statusTip.node}
        </span>
        <span className={styles.rowMain}>
          <span className={styles.rowTitle}>{a.title}</span>
          <span className={styles.rowFacts}>
            <Fact icon={ListChecks} label={t.factQuestions(q)}>{q}</Fact>
            <Fact icon={Users} label={t.factStudents(s)}>{s}</Fact>
            {a.due_at
              ? <Fact icon={CalendarClock} label={`${t.due} ${formatDateTime(a.due_at)}`}>{shortDate(a.due_at)}</Fact>
              : <Fact icon={CalendarClock} tone="quiet" label={t.noDue} />}
            {multiLang && <span className={styles.langChip}>{langNames[a.programming_language] ?? a.programming_language}</span>}
          </span>
        </span>
        <ChevronLeft size={18} className={styles.chevron} aria-hidden="true" />
      </Link>
    </li>
  );
}

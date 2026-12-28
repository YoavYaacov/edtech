import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarClock, ChevronLeft, ClipboardList, FilePlus2, ListChecks, Lock, PencilLine, Plus, Send, Users } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Button from '../../components/ui/Button';
import IconButton from '../../components/ui/IconButton';
import CourseGroups from '../../components/ui/CourseGroups';
import Select from '../../components/ui/Select';
import TextField from '../../components/ui/TextField';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useTooltip } from '../../components/ui/Tooltip';
import { addRecipient, createAssignment, fetchAssignments } from './assignmentsApi';
import { courseLanguageList, fetchCourses } from '../content/contentApi';
import { useAuth } from '../auth/AuthProvider';
import { useAsync } from '../../lib/useAsync';
import { isDemoActive } from '../../demo/demoMode';
import { newAssignment as na } from '../../i18n/he';
import { assignmentLabels as AL, assignmentLanguage as al, assignments as t, common, errors, formatDateTime, languages as langNames } from '../../i18n/he';
import styles from './assignments.module.css';

export const statusTone = { draft: 'butter', published: 'mint', closed: 'neutral' };

export default function AssignmentsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useAsync(() => fetchAssignments(), []);
  const coursesQ = useAsync(() => fetchCourses(), []);
  const [searchParams] = useSearchParams();
  const [creating, setCreating] = useState(searchParams.get('new') === '1'); // the teacher home's "new assignment" opens the form directly
  const [courseId, setCourseId] = useState(searchParams.get('course') ?? ''); // prefilled from the teacher home
  const presetStudent = searchParams.get('student');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const courses = (coursesQ.data ?? []).filter((c) => !c.is_archived);
  const selectedCourse = courses.find((c) => c.id === (courses.some((c) => c.id === courseId) ? courseId : courses[0]?.id));
  const createLangs = courseLanguageList(selectedCourse);

  async function create(e) {
    e.preventDefault();
    const cid = courses.some((c) => c.id === courseId) ? courseId : courses[0]?.id;
    if (!title.trim()) return setError(t.titleRequired);
    setBusy(true);
    setError('');
    const chosen = courses.find((c) => c.id === cid);
    const langs = courseLanguageList(chosen);
    const { data, error: err } = await createAssignment(user.id, { courseId: cid, title: title.trim(), language: langs.length > 1 ? (langs.includes(language) ? language : chosen.programming_language) : undefined });
    setBusy(false);
    if (err) return setError(errors.generic);
    if (presetStudent) await addRecipient(data.id, presetStudent); // "new assignment" from a private student: recipient already chosen (a draft; nothing is published)
    navigate(`/teacher/assignments/${data.id}`);
  }

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle}
        actions={!creating && courses.length > 0 && (
          <>
            <IconButton icon={FilePlus2} variant="secondary" label={isDemoActive() ? na.entry : na.liveEntry} onClick={() => navigate('/teacher/assignments/new')} />
            <Button icon={Plus} onClick={() => setCreating(true)}>{t.newAssignment}</Button>
          </>
        )} />

      {creating && (
        <form className={styles.panel} onSubmit={create} noValidate>
          <h2 className={styles.panelTitle}>{t.newAssignment}</h2>
          <div className={styles.createGrid}>
            <TextField label={t.titleLabel} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus />
            <Select label={t.course} value={courses.some((c) => c.id === courseId) ? courseId : (courses[0]?.id || '')} onChange={(e) => setCourseId(e.target.value)}
              options={courses.map((c) => ({ value: c.id, label: c.title }))} />
            {createLangs.length > 1 && (
              <Select label={al.label} value={createLangs.includes(language) ? language : selectedCourse.programming_language}
                onChange={(e) => setLanguage(e.target.value)} hint={al.hint}
                options={createLangs.map((l) => ({ value: l, label: langNames[l] ?? l }))} />
            )}
          </div>
          {error && <p className={styles.errorNote} role="alert">{error}</p>}
          <div className={styles.actionsRow}>
            <Button variant="ghost" onClick={() => setCreating(false)} disabled={busy}>{common.cancel}</Button>
            <Button type="submit" loading={busy}>{busy ? t.creating : t.create}</Button>
          </div>
        </form>
      )}

      {(list.status === 'loading' || coursesQ.status === 'loading') && <LoadingState />}
      {(list.status === 'error' || coursesQ.status === 'error') && <ErrorState message={errors.generic} onRetry={list.reload} />}
      {list.status === 'ready' && coursesQ.status === 'ready' && list.data.length === 0 && !creating && (
        <EmptyState icon={ClipboardList} title={t.emptyTitle} body={courses.length ? t.emptyBody : t.needCourse}
          action={courses.length > 0 && <Button icon={Plus} onClick={() => setCreating(true)}>{t.newAssignment}</Button>} />
      )}
      {list.status === 'ready' && list.data.length > 0 && (
        <CourseGroups items={list.data} getId={(a) => a.course?.id} getTitle={(a) => a.course?.title}
          scope="teacher-assignments" enabled={courses.length >= 2}>
          {(items) => (
          <ul className={`${styles.list} motion-stagger`} data-look={searchParams.get('look') === 'b' ? 'b' : 'a'}>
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

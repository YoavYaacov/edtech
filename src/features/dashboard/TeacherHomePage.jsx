import { Link } from 'react-router-dom';
import { ChevronLeft, ClipboardCheck, ClipboardList, RefreshCw, UserPlus, Plus } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Section from '../../components/ui/Section';
import Notice from '../../components/ui/Notice';
import { EmptyState, LoadingState } from '../../components/ui/States';
import { useAuth } from '../auth/AuthProvider';
import { useAsync } from '../../lib/useAsync';
import { fetchMyStudents } from '../students/studentsApi';
import { fetchCourses, fetchClasses } from '../content/contentApi';
import { fetchAssignments } from '../assignments/assignmentsApi';
import { fetchReviewQueue } from '../review/reviewApi';
import { fetchActiveQuestionCount } from '../questions/questionsApi';
import { useTaChanges } from '../classes/TaChangesBanner';
import { assignmentLabels as AL, common, formatDate, taSync, teacherHome as t } from '../../i18n/he';
import { statusTone } from '../assignments/AssignmentsPage';
import styles from './dashboard.module.css';

const MAX_ASSIGNMENTS = 6;
const MAX_CLASSES = 8;

// Every figure here comes from existing data (students, courses, classes, assignments, the review queue,
// TeacherApp differences). Nothing is estimated or invented.
function Row({ to, icon: Icon, children, meta }) {
  return (
    <li>
      <Link to={to} className={styles.row}>
        {Icon && <Icon size={18} aria-hidden="true" className={styles.rowIcon} />}
        <span className={styles.rowMain}>{children}</span>
        {meta}
        <ChevronLeft size={16} aria-hidden="true" className={styles.chevron} />
      </Link>
    </li>
  );
}

function SectionError({ onRetry }) {
  return (
    <Notice tone="error" action={<Button variant="ghost" icon={RefreshCw} onClick={onRetry}>{t.retry}</Button>}>{t.loadFailed}</Notice>
  );
}

function Attention({ queue, assignments, taItems }) {
  if (queue.status === 'loading' || assignments.status === 'loading') return <p className={styles.quiet}>{common.loading}</p>;
  const reviews = queue.data?.length ?? 0;
  const drafts = (assignments.data ?? []).filter((a) => a.status === 'draft').length;
  if (!reviews && !drafts && taItems.length === 0) {
    return (queue.status === 'error' || assignments.status === 'error') ? null : <p className={styles.quiet}>{t.attentionNone}</p>;
  }
  return (
    <Section.List>
      {reviews > 0 && <Row to="/teacher/review" icon={ClipboardCheck}>{t.reviewsWaiting(reviews)}</Row>}
      {drafts > 0 && <Row to="/teacher/assignments" icon={ClipboardList}>{t.draftsWaiting(drafts)}</Row>}
      {taItems.map((i) => <Row key={i.key} to={i.to} icon={RefreshCw} meta={<span className={styles.meta}>{taSync.review}</span>}>{i.text}</Row>)}
    </Section.List>
  );
}

export default function TeacherHomePage() {
  const { user, profile } = useAuth();
  const studentsQ = useAsync(() => fetchMyStudents(user.id), [user.id]);
  const coursesQ = useAsync(() => fetchCourses(), []);
  const assignmentsQ = useAsync(() => fetchAssignments(), []);
  const queueQ = useAsync(() => fetchReviewQueue(), []);
  const countQ = useAsync(() => fetchActiveQuestionCount(), []);
  const taItems = useTaChanges();

  const activeCourses = (coursesQ.data ?? []).filter((c) => !c.is_archived);
  const courseIds = activeCourses.map((c) => c.id).join(',');
  const classesQ = useAsync(async () => {
    const results = await Promise.all(activeCourses.map((c) => fetchClasses(c.id)));
    const failed = results.find((r) => r.error);
    return {
      data: failed ? null : results.flatMap((r, i) => (r.data ?? []).map((cl) => ({ ...cl, courseTitle: activeCourses[i].title }))),
      error: failed?.error ?? null,
    };
  }, [courseIds]);

  const activeStudents = (studentsQ.data ?? []).filter((r) => r.status === 'active').length;
  const pendingByAssignment = new Map();
  for (const g of queueQ.data ?? []) pendingByAssignment.set(g.assignmentId, (pendingByAssignment.get(g.assignmentId) ?? 0) + 1);
  const recent = (assignmentsQ.data ?? []).slice(0, MAX_ASSIGNMENTS);
  const classes = (classesQ.data ?? []).slice(0, MAX_CLASSES);
  const firstRun = studentsQ.status === 'ready' && activeStudents === 0 && coursesQ.status === 'ready' && activeCourses.length === 0;

  return (
    <>
      <PageHeader title={common.hello(profile.full_name)}
        actions={<>
          <Button variant="outline" icon={UserPlus} to="/teacher/students">{t.inviteStudent}</Button>
          <Button icon={Plus} to="/teacher/assignments?new=1">{t.newAssignment}</Button>
        </>} />

      {firstRun ? (
        <EmptyState icon={UserPlus} title={t.noStudentsTitle} body={t.noStudentsBody}
          action={<Link to="/teacher/students" className={styles.linkButton}>{t.inviteFirst}</Link>} />
      ) : (
        <div className={styles.layout}>
          <div className={styles.main}>
            <Section title={t.attention} id="home-attention">
              <Attention queue={queueQ} assignments={assignmentsQ} taItems={taItems} />
            </Section>

            <Section title={t.assignments} id="home-assignments"
              action={<Link to="/teacher/assignments" className={styles.sectionLink}>{t.allAssignments}</Link>}>
              {assignmentsQ.status === 'loading' && <LoadingState />}
              {assignmentsQ.status === 'error' && <SectionError onRetry={assignmentsQ.reload} />}
              {assignmentsQ.status === 'ready' && recent.length === 0 && <p className={styles.quiet}>{t.noAssignments}</p>}
              {assignmentsQ.status === 'ready' && recent.length > 0 && (
                <Section.List>
                  {recent.map((a) => {
                    const pending = pendingByAssignment.get(a.id) ?? 0;
                    const recipients = a.assignment_students?.[0]?.count ?? 0;
                    return (
                      <Row key={a.id} to={`/teacher/assignments/${a.id}`}
                        meta={<span className={styles.badges}>
                          {pending > 0 && <Badge tone="butter">{t.pendingBadge(pending)}</Badge>}
                          <Badge tone={statusTone[a.status]}>{AL.status[a.status] ?? a.status}</Badge>
                        </span>}>
                        <span className={styles.rowTitle}>{a.title}</span>
                        <span className={styles.rowSub}>
                          {[a.course?.title, a.due_at ? t.dueOn(formatDate(a.due_at)) : null, t.recipients(recipients)].filter(Boolean).join(' · ')}
                        </span>
                      </Row>
                    );
                  })}
                </Section.List>
              )}
            </Section>
          </div>

          <aside className={styles.side}>
            <Section title={t.classes} id="home-classes"
              action={<Link to="/teacher/classes" className={styles.sectionLink}>{t.allClasses}</Link>}>
              {(coursesQ.status === 'loading' || (coursesQ.status === 'ready' && classesQ.status === 'loading' && !classesQ.data)) && <LoadingState />}
              {(coursesQ.status === 'error' || classesQ.status === 'error') && <SectionError onRetry={() => { coursesQ.reload(); classesQ.reload(); }} />}
              {coursesQ.status === 'ready' && classesQ.status === 'ready' && classes.length === 0 && <p className={styles.quiet}>{t.noClasses}</p>}
              {classesQ.status === 'ready' && classes.length > 0 && (
                <Section.List>
                  {classes.map((c) => (
                    <Row key={c.id} to={`/teacher/classes/${c.id}`}>
                      <span className={styles.rowTitle}>{c.title}</span>
                      <span className={styles.rowSub}>{c.courseTitle} · {t.members(c.members?.length ?? 0)}</span>
                    </Row>
                  ))}
                </Section.List>
              )}
            </Section>

            <Section title={t.system} id="home-system">
              <Section.List>
                {studentsQ.status === 'ready' && <Row to="/teacher/students">{t.studentsCount(activeStudents)}</Row>}
                {coursesQ.status === 'ready' && <Row to="/teacher/courses">{t.coursesCount(activeCourses.length)}</Row>}
                {countQ.status === 'ready' && <Row to="/teacher/questions">{t.questionsCount(countQ.data)}</Row>}
              </Section.List>
            </Section>
          </aside>
        </div>
      )}
    </>
  );
}

import { Link } from 'react-router-dom';
import HueAvatar from '../../components/ui/HueAvatar';
import { ChevronLeft, ClipboardPlus, GraduationCap, RefreshCw, UserPlus } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import IconButton from '../../components/ui/IconButton';
import Button from '../../components/ui/Button';
import Section from '../../components/ui/Section';
import Notice from '../../components/ui/Notice';
import { EmptyState, LoadingState } from '../../components/ui/States';
import { useAuth } from '../auth/AuthProvider';
import { useAsync } from '../../lib/useAsync';
import { fetchMyStudents, fetchStudentCourses, fetchStudentOpenAssignments } from '../students/studentsApi';
import { fetchTeacherClasses } from '../classes/classesApi';
import { isRegularClass } from '../classes/classKind';
import { common, teacherHome as t } from '../../i18n/he';
import styles from './dashboard.module.css';
import { useLiveRefresh } from '../../lib/live';

// The teacher's working surface: my classes, and my private students (students who belong to no class).
// Only real data. What depends on the class↔assignment model (open assignments per class, topics, due dates,
// progress) is not shown until that model exists — nothing is inferred. Operational items (reviews waiting)
// live in the notification bell; integration (TeacherApp) matters live in the classes screen.
function SectionError({ onRetry }) {
  return <Notice tone="error" action={<Button variant="ghost" icon={RefreshCw} onClick={onRetry}>{t.retry}</Button>}>{t.loadFailed}</Notice>;
}

export default function TeacherHomePage() {
  const { user, profile } = useAuth();
  const studentsQ = useAsync(() => fetchMyStudents(user.id), [user.id]);
  const classesQ = useAsync(() => fetchTeacherClasses(), []);

  // a private student is one in no regular class; the student's hidden personal class (M12) does not count as a class
  const regular = (classesQ.data ?? []).filter(isRegularClass);
  const inClass = new Set(regular.flatMap((c) => c.members.map((m) => m.student_id)));
  const privateStudents = (studentsQ.data ?? [])
    .filter((r) => r.status === 'active' && !inClass.has(r.student.id))
    .map((r) => r.student);
  const idsKey = privateStudents.map((s) => s.id).join(',');
  const coursesQ = useAsync(async () => (idsKey ? fetchStudentCourses(idsKey.split(',')) : { data: [], error: null }), [idsKey]);
  const openQ = useAsync(async () => (idsKey ? fetchStudentOpenAssignments(idsKey.split(',')) : { data: [], error: null }), [idsKey]);
  // live updates (M20)
  useLiveRefresh(['roster'], classesQ.reload, { delay: 500 });
  useLiveRefresh(['progress'], openQ.reload, { delay: 500 });

  const coursesOf = (id) => (coursesQ.data ?? []).filter((r) => r.student_id === id && r.course && !r.course.is_archived).map((r) => r.course);
  const openOf = (id) => (openQ.data ?? []).filter((r) => r.student_id === id && r.assignment);

  const classes = regular;
  const firstRun = studentsQ.status === 'ready' && classesQ.status === 'ready'
    && classes.length === 0 && (studentsQ.data ?? []).filter((r) => r.status === 'active').length === 0;

  return (
    <>
      <PageHeader title={common.hello(profile.full_name)}
        actions={<>
          <Button variant="outline" icon={UserPlus} to="/teacher/students">{t.inviteStudent}</Button>
          <Button icon={ClipboardPlus} to="/teacher/assignments/new">{t.newAssignment}</Button>
        </>} />

      {firstRun ? (
        <EmptyState icon={UserPlus} title={t.noStudentsTitle} body={t.noStudentsBody}
          action={<Link to="/teacher/students" className={styles.linkButton}>{t.inviteFirst}</Link>} />
      ) : (
        <div className={styles.stack}>
          <Section title={t.myClasses} id="home-classes"
            action={<Link to="/teacher/classes" className={styles.sectionLink}>{t.allClasses}</Link>}>
            {classesQ.status === 'loading' && <LoadingState />}
            {classesQ.status === 'error' && <SectionError onRetry={classesQ.reload} />}
            {classesQ.status === 'ready' && classes.length === 0 && <p className={styles.quiet}>{t.noClasses}</p>}
            {classesQ.status === 'ready' && classes.length > 0 && (
              <Section.List>
                {classes.map((c) => (
                  <li key={c.id} className={styles.itemRow}>
                    <Link to={`/teacher/classes/${c.id}`} className={styles.row}>
                      <HueAvatar seed={c.id} icon={GraduationCap} shape="tile" />
                      <span className={styles.rowMain}>
                        <span className={styles.rowTitle}>{c.title}</span>
                        <span className={styles.rowSub}>{[c.course?.title, t.members(c.members.length)].filter(Boolean).join(' · ')}</span>
                      </span>
                      <ChevronLeft size={16} aria-hidden="true" className={styles.chevron} />
                    </Link>
                    <IconButton icon={ClipboardPlus} to={`/teacher/assignments/new?course=${c.course_id}&class=${c.id}`} label={`${t.newAssignmentFor} — ${c.title}`} />
                  </li>
                ))}
              </Section.List>
            )}
          </Section>

          {(studentsQ.status === 'error') && <SectionError onRetry={studentsQ.reload} />}
          {studentsQ.status === 'ready' && classesQ.status === 'ready' && (
            <Section title={t.privateStudents} id="home-private"
              action={<Link to="/teacher/students" className={styles.sectionLink}>{t.allStudents}</Link>}>
              {privateStudents.length === 0 && <p className={styles.quiet}>{t.noPrivate}</p>}
              {privateStudents.length > 0 && (
                <Section.List>
                  {privateStudents.map((s) => {
                    const courses = coursesOf(s.id);
                    const open = openOf(s.id);
                    return (
                      <li key={s.id} className={styles.itemRow}>
                        <Link to={`/teacher/private/${s.id}`} className={styles.row}>
                          <HueAvatar seed={s.id} name={s.full_name} />
                          <span className={styles.rowMain}>
                            <span className={styles.rowTitle}>{s.full_name}</span>
                            <span className={styles.rowSub}>
                              {[courses.length ? courses.map((c) => c.title).join(', ') : t.noCourse,
                                open.length ? t.openAssignments(open.length) : null].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          <ChevronLeft size={16} aria-hidden="true" className={styles.chevron} />
                        </Link>
                        <IconButton icon={ClipboardPlus} to={`/teacher/assignments/new?student=${s.id}${courses[0] ? `&course=${courses[0].id}` : ''}`}
                          label={`${t.newAssignment} — ${s.full_name}`} />
                      </li>
                    );
                  })}
                </Section.List>
              )}
            </Section>
          )}
        </div>
      )}
    </>
  );
}

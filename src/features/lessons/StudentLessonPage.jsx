import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { useAdoptCourse } from '../student/ActiveCourse';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useAuth } from '../auth/AuthProvider';
import { useAsync } from '../../lib/useAsync';
import LessonFrame from './LessonFrame';
import { fetchStudentLesson } from './lessonsApi';
import { progressKey } from './lessonProgress';
import { pickCodeLang, readCodeLang, writeCodeLang } from './codeLang';
import { useLessonDone } from './useLessonDone';
import { recordLessonView } from './lessonViews';
import { studentLessons as t } from '../../i18n/he';
import styles from './lessons.module.css';

// The shell (this page + AppShell) owns the header and navigation; the lesson owns everything below it.
export default function StudentLessonPage() {
  const { lessonId } = useParams();
  const { user } = useAuth();
  const q = useAsync(() => fetchStudentLesson(lessonId, user.id), [lessonId, user.id]);
  useAdoptCourse(q.data?.lesson?.course?.id);
  const done = useLessonDone('/student/library');
  // the mark in the library (M22): opened when the lesson shows, completed on the ✓ of its last step
  const shownId = q.data?.lesson?.id ?? null;
  useEffect(() => { if (shownId) recordLessonView(user.id, shownId, false); }, [shownId, user.id]);
  const onDone = () => { if (shownId) recordLessonView(user.id, shownId, true); done(); };
  if (q.status === 'loading') return <LoadingState />;
  if (q.status === 'error') return <ErrorState message={t.loadError} onRetry={q.reload} />;
  if (!q.data) return <EmptyState title={t.notFoundTitle} body={t.notFoundBody} action={<Link to="/student/library">{t.back}</Link>} />;
  const { lesson, html } = q.data;
  const courseId = lesson.course?.id ?? null;
  const codeLang = pickCodeLang({ saved: readCodeLang(user.id, courseId), enrollment: q.data.codeLang, course: lesson.course?.programming_language });
  return (
    <>
      <nav className={styles.crumbs} aria-label={t.back}>
        <Link to="/student/library">{t.back}</Link><ChevronLeft size={14} aria-hidden="true" />
        {lesson.course && <><Link to={`/student/subjects/${lesson.course.id}`}>{lesson.course.title}</Link><ChevronLeft size={14} aria-hidden="true" /></>}
        <span aria-current="page">{lesson.title}</span>
      </nav>
      <div className={styles.lessonWrap} data-lesson-page="">
        <LessonFrame key={lesson.published_version_id} html={html} title={t.frameTitle(lesson.title)}
          storageKey={progressKey(user.id, lesson.id, lesson.published_version_id)} fill
          codeLang={codeLang} onCodeLang={(l) => writeCodeLang(user.id, courseId, l)} onDone={onDone} />
      </div>
    </>
  );
}

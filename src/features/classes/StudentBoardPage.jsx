import { Navigate } from 'react-router-dom';
import PageHeader from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useAsync } from '../../lib/useAsync';
import ClassBoard from './ClassBoard';
import { useActiveCourse } from '../student/ActiveCourse';
import { fetchMyClasses } from './classesApi';
import { board as t, errors } from '../../i18n/he';

export default function StudentBoardPage() {
  const mine = useAsync(() => fetchMyClasses(), []);
  const { active } = useActiveCourse();
  if (mine.status === 'loading') return <LoadingState />;
  if (mine.status === 'error') return <ErrorState message={errors.generic} onRetry={mine.reload} />;
  const classes = (mine.data ?? []).filter((c) => !active || c.course_id === active.id); // the board belongs to the active course
  if (classes.length === 0) return <Navigate to="/student" replace />; // no class in this course: there is no board to show
  const current = classes[0];
  return (
    <>
      <PageHeader title={t.title} subtitle={`${current.course_title} · ${current.class_title}`} />
      <ClassBoard key={current.class_id} classId={current.class_id}
        lessonHref={(id) => `/student/lessons/${id}`} assignmentHref={(id) => `/student/assignments/${id}`} />
    </>
  );
}

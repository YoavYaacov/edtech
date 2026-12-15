import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { RefreshCw, UserRound } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Button from '../../components/ui/Button';
import { EmptyState, LoadingState } from '../../components/ui/States';
import { openPrivatePage } from './privateApi';
import { nav, privateStudent as t } from '../../i18n/he';

// /teacher/private/:studentId[?course=…] — opens the private student's own page in that course (or the first one).
// The page itself is the class page of the student's hidden personal class; this screen only finds or makes it.
export default function PrivateStudentPage() {
  const { studentId } = useParams();
  const [params] = useSearchParams();
  const course = params.get('course');
  const navigate = useNavigate();
  const [state, setState] = useState(null); // null = opening; { error, classId }
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState(null);
    openPrivatePage(studentId, course).then((r) => {
      if (!live) return;
      if (r.classId && !r.error) navigate(`/teacher/classes/${r.classId}`, { replace: true });
      else setState(r);
    });
    return () => { live = false; };
  }, [studentId, course, attempt, navigate]);

  if (!state) return <LoadingState label={t.opening} />;
  const back = { to: '/teacher', label: nav.teacherHome };
  const body = {
    noCourse: t.noCourse,
    in_class: t.inClass(state.course?.title ?? ''),
    not_my_student: t.notMine,
    not_enrolled: t.notEnrolled,
  }[state.error] ?? t.failed;
  const action = state.error === 'noCourse' ? <Link to="/teacher/students">{t.toStudents}</Link>
    : state.error === 'in_class' && state.classId ? <Link to={`/teacher/classes/${state.classId}`}>{t.toClass}</Link>
      : !['not_my_student', 'not_enrolled'].includes(state.error) ? <Button variant="ghost" icon={RefreshCw} onClick={() => setAttempt((n) => n + 1)}>{t.retry}</Button>
        : null;
  return (
    <>
      <PageHeader title={t.badge} back={back} />
      <EmptyState icon={UserRound} title={t.badge} body={body} action={action} />
    </>
  );
}

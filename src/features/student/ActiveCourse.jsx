import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { BookOpen, ChevronLeft } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { useAsync } from '../../lib/useAsync';
import { readActiveCourse, writeActiveCourse } from '../../lib/activeCourse';
import { fetchMySubjects } from './studentApi';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { studentCourse as t } from '../../i18n/he';
import styles from './activeCourse.module.css';
import studentStyles from './student.module.css';
import { useLiveRefresh } from '../../lib/live';

// The active course is the context of the whole learning environment (home, assignments, board, lessons, library, map).
// One course → entered directly, no tabs. Two or more → a picker after every new login, then tabs to switch.
const Ctx = createContext({ active: null, courses: [], setActive: () => {}, adopt: () => {}, ready: true });
export const useActiveCourse = () => useContext(Ctx);

// A page that belongs to one course (a lesson, an assignment, a subject map) makes it the active one, so a link or a
// notification opened directly lands inside the right course. Courses the student is not enrolled in are ignored.
export function useAdoptCourse(courseId) {
  const { adopt } = useActiveCourse();
  useEffect(() => { if (courseId) adopt(courseId); }, [courseId, adopt]);
}

export function ActiveCourseProvider({ children }) {
  const { user } = useAuth();
  const q = useAsync(() => fetchMySubjects(user.id), [user.id]);
  useLiveRefresh(['classes'], q.reload); // live updates (M20): a class joined elsewhere shows at once
  const courses = useMemo(() => (q.status === 'ready' ? q.data : []), [q.status, q.data]);
  const [activeId, setActiveId] = useState(() => readActiveCourse(user.id));
  const active = courses.length === 1 ? courses[0] : courses.find((c) => c.id === activeId) ?? null;
  const setActive = useCallback((id) => { setActiveId(id); writeActiveCourse(user.id, id); }, [user.id]);
  const adopt = useCallback((id) => { if (courses.some((c) => c.id === id)) setActive(id); }, [courses, setActive]);
  const value = useMemo(() => ({ active, courses, setActive, adopt, ready: q.status !== 'loading', status: q.status, reload: q.reload }),
    [active, courses, setActive, adopt, q.status, q.reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// Routes that belong to one specific course adopt it themselves; the rest need an active course first.
const OWN_COURSE = /^\/student\/(subjects\/[^/]+|assignments\/[^/]+|lessons\/[^/]+)$/;

export function CoursePicker() {
  const { courses, setActive } = useActiveCourse();
  return (
    <section aria-labelledby="course-pick">
      <h1 id="course-pick" className={styles.pickTitle}>{t.pickTitle}</h1>
      <ul className={`${studentStyles.grid} motion-stagger`}>
        {courses.map((c) => (
          <li key={c.id}>
            <button type="button" className={`${studentStyles.subjectCard} ${styles.pickCard}`} onClick={() => setActive(c.id)}>
              <span className={studentStyles.subjectIcon}><BookOpen size={24} aria-hidden="true" /></span>
              <span className={studentStyles.subjectName}>{c.title}</span>
              <ChevronLeft size={20} className={studentStyles.chev} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Rendered in place of <Outlet/> by the student layout.
export function CourseGate() {
  const outlet = useOutlet(); const { pathname, search } = useLocation();
  const { active, courses, ready, status, reload } = useActiveCourse();
  if (!ready) return <LoadingState />;
  if (status === 'error') return <ErrorState message={t.loadError} onRetry={reload} />;
  // a link that names its course (a board notification: /student/board/board?course=…) is a page of that course too
  const named = new URLSearchParams(search).get('course');
  const ownCourse = OWN_COURSE.test(pathname) || (pathname.startsWith('/student/board') && courses.some((c) => c.id === named));
  if (courses.length >= 2 && !active && !ownCourse) return <CoursePicker />;
  return outlet;
}

// Tabs at the top of the learning environment. Hidden for a single course (and while the picker is shown).
export function CourseTabs() {
  const { courses, active, setActive } = useActiveCourse();
  const navigate = useNavigate(); const { pathname } = useLocation();
  if (courses.length < 2 || !active) return null;
  const pick = (id) => {
    if (id === active.id) return;
    setActive(id);
    // switching subject always lands on the home of the new subject, never on the same sub-screen of the other one
    if (pathname !== '/student') navigate('/student');
  };
  const onKey = (e, i) => {
    const d = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0; // RTL: left = next
    if (!d) return;
    e.preventDefault(); const n = courses[(i + d + courses.length) % courses.length];
    pick(n.id); document.getElementById(`ctab-${n.id}`)?.focus();
  };
  return (
    <div className={styles.tabsWrap} data-vt-part="coursetabs">
      <div role="tablist" aria-label={t.tabsLabel} className={styles.tabs}>
        {courses.map((c, i) => (
          <button key={c.id} id={`ctab-${c.id}`} type="button" role="tab" aria-selected={c.id === active.id}
            tabIndex={c.id === active.id ? 0 : -1} className={styles.tab} onClick={() => pick(c.id)} onKeyDown={(e) => onKey(e, i)}>
            {c.title}
          </button>
        ))}
      </div>
    </div>
  );
}

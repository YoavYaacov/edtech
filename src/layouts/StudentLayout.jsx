import { useMemo } from 'react';
import { StudentClassHome } from '../features/classes/StudentBoardPage';
import SubjectsPage from '../features/student/SubjectsPage';
import LibraryPage from '../features/student/LibraryPage';
import SubjectMapPage from '../features/student/SubjectMapPage';
import { Home, BookOpen, Library, School } from 'lucide-react';
import AppShell from './AppShell';
import { useCourseClasses } from '../features/chat/useCourseClasses';
import { ActiveCourseProvider, CourseGate, CourseTabs, useActiveCourse } from '../features/student/ActiveCourse';
import { useMyClassKind } from '../features/classes/useMyClassInCourse';
import { nav } from '../i18n/he';

// `page`: the screen, so the phone slide can prepare the neighbours' real screens.
// The class page is the student's home (Yoav 31.12): one first tab, named for what it is.
const items = [
  { to: '/student', hue: 24, label: nav.studentBoard, icon: School, end: true, page: StudentClassHome },
  { to: '/student/subjects', hue: 150, label: nav.studentSubjects, icon: BookOpen, page: SubjectsPage },
  { to: '/student/library', hue: 205, label: nav.studentLibrary, icon: Library, page: LibraryPage },
];

// The chat icon shows only once a course is active: until the student picks one, the chat has nothing to open.
// The chat list and its number show this course's class chats only, plus the personal chat with the teacher.
// The first tab is the class page of the active course: "my class", "my page" for a private student, "home" with no class.
function StudentShell() {
  const { active } = useActiveCourse();
  const kind = useMyClassKind(active?.id); // null: no class in this course; undefined: still loading
  const chatClasses = useCourseClasses(active?.id); // the chat number counts only this course's chats
  const visible = useMemo(() => items
    .map((i) => (i.to !== '/student' || kind === 'class' || kind === undefined ? i
      : kind === 'personal' ? { ...i, label: nav.studentPersonal } : { ...i, label: nav.studentHome, icon: Home, hue: 262 }))
    // with a course active, the subjects tab opens straight on that course's map (SubjectsPage redirects there)
    .map((i) => (i.to === '/student/subjects' && active
      ? { ...i, page: SubjectMapPage, home: `/student/subjects/${active.id}`, params: { courseId: active.id } } : i)), [kind, active]);
  return <AppShell items={visible} top={<CourseTabs />} outlet={<CourseGate />} chat={Boolean(active)} chatClasses={chatClasses} prepare={Boolean(active)} />;
}

// The active course is the context of the whole student environment: the tabs sit above every page.
export default function StudentLayout() {
  return (
    <ActiveCourseProvider>
      <StudentShell />
    </ActiveCourseProvider>
  );
}

import { useMemo } from 'react';
import { Home, BookOpen, Library, MessageSquare } from 'lucide-react';
import AppShell from './AppShell';
import { ActiveCourseProvider, CourseGate, CourseTabs, useActiveCourse } from '../features/student/ActiveCourse';
import { useMyClassInCourse } from '../features/classes/useMyClassInCourse';
import { nav } from '../i18n/he';

const items = [
  { to: '/student', hue: 262, label: nav.studentHome, icon: Home, end: true },
  { to: '/student/subjects', hue: 150, label: nav.studentSubjects, icon: BookOpen },
  { to: '/student/library', hue: 205, label: nav.studentLibrary, icon: Library },
  { to: '/student/board', hue: 24, label: nav.studentBoard, icon: MessageSquare },
];

// The class board only exists for a student who is in a class of the active course; a private student has no board.
function StudentShell() {
  const { active } = useActiveCourse();
  const hasClass = useMyClassInCourse(active?.id);
  const visible = useMemo(() => items.filter((i) => i.to !== '/student/board' || hasClass), [hasClass]);
  return <AppShell items={visible} top={<CourseTabs />} outlet={<CourseGate />} />;
}

// The active course is the context of the whole student environment: the tabs sit above every page.
export default function StudentLayout() {
  return (
    <ActiveCourseProvider>
      <StudentShell />
    </ActiveCourseProvider>
  );
}

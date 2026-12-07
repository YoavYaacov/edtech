import { Home, BookOpen, Library, MessageSquare } from 'lucide-react';
import AppShell from './AppShell';
import { ActiveCourseProvider, CourseGate, CourseTabs } from '../features/student/ActiveCourse';
import { nav } from '../i18n/he';

const items = [
  { to: '/student', label: nav.studentHome, icon: Home, end: true },
  { to: '/student/subjects', label: nav.studentSubjects, icon: BookOpen },
  { to: '/student/library', label: nav.studentLibrary, icon: Library },
  { to: '/student/board', label: nav.studentBoard, icon: MessageSquare },
];

// The active course is the context of the whole student environment: the tabs sit above every page.
export default function StudentLayout() {
  return (
    <ActiveCourseProvider>
      <AppShell items={items} top={<CourseTabs />} outlet={<CourseGate />} />
    </ActiveCourseProvider>
  );
}

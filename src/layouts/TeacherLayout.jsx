import { ClipboardCheck, ClipboardList, FileQuestion, GraduationCap, LayoutDashboard, Library, MonitorPlay, Users } from 'lucide-react';
import { lazy } from 'react';
import AppShell from './AppShell';
import TeacherHomePage from '../features/dashboard/TeacherHomePage';
import { pages } from '../routes/lazyPages';
import { nav } from '../i18n/he';

// The bottom-bar items carry their screen (`page`), so the phone slide can prepare the neighbours' real screens.
const TeacherClassesPage = lazy(pages.TeacherClassesPage);
const AssignmentsPage = lazy(pages.AssignmentsPage);
const ReviewQueuePage = lazy(pages.ReviewQueuePage);

// Add items here as later phases add pages. hue: the area's colour (icon tile, active item, page accents); all distinct.
const items = [
  { to: '/teacher', hue: 262, label: nav.teacherHome, icon: LayoutDashboard, primary: true, end: true, page: TeacherHomePage },
  { to: '/teacher/students', hue: 205, label: nav.students, icon: Users },
  { to: '/teacher/courses', hue: 150, label: nav.courses, icon: Library },
  { to: '/teacher/classes', hue: 24, label: nav.classes, icon: GraduationCap, primary: true, page: TeacherClassesPage },
  { to: '/teacher/lessons', hue: 335, label: nav.lessons, icon: MonitorPlay },
  { to: '/teacher/questions', hue: 45, label: nav.questionBank, icon: FileQuestion },
  { to: '/teacher/assignments', hue: 185, label: nav.assignments, icon: ClipboardList, primary: true, page: AssignmentsPage },
  { to: '/teacher/review', hue: 290, label: nav.reviews, icon: ClipboardCheck, primary: true, page: ReviewQueuePage },
];

export default function TeacherLayout() {
  return <AppShell items={items} />;
}

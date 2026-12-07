import { ClipboardCheck, ClipboardList, FileQuestion, GraduationCap, LayoutDashboard, Library, MonitorPlay, Users } from 'lucide-react';
import AppShell from './AppShell';
import { nav } from '../i18n/he';

// Add items here as later phases add pages.
const items = [
  { to: '/teacher', label: nav.teacherHome, icon: LayoutDashboard, primary: true, end: true },
  { to: '/teacher/students', label: nav.students, icon: Users },
  { to: '/teacher/courses', label: nav.courses, icon: Library },
  { to: '/teacher/classes', label: nav.classes, icon: GraduationCap, primary: true },
  { to: '/teacher/lessons', label: nav.lessons, icon: MonitorPlay },
  { to: '/teacher/questions', label: nav.questionBank, icon: FileQuestion },
  { to: '/teacher/assignments', label: nav.assignments, icon: ClipboardList, primary: true },
  { to: '/teacher/review', label: nav.reviews, icon: ClipboardCheck, primary: true },
];

export default function TeacherLayout() {
  return <AppShell items={items} />;
}

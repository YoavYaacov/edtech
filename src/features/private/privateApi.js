import { ensurePersonalClass } from '../classes/classesApi';
import { fetchStudentCourses } from '../students/studentsApi';

// Opens the private student's page for one course (M12): picks the course, then the personal class of that course
// (made on first open, reused after). Returns where to go, or why it can't open.
export async function openPrivatePage(studentId, wantedCourseId) {
  const courses = await fetchStudentCourses([studentId]);
  if (courses.error) return { error: 'failed' };
  const list = (courses.data ?? []).map((r) => r.course).filter((c) => c && !c.is_archived);
  if (!list.length) return { error: 'noCourse' };
  const course = list.find((c) => c.id === wantedCourseId) ?? list[0];
  const { data, error } = await ensurePersonalClass(course.id, studentId);
  if (error) return { error: 'failed', course };
  if (!data?.ok) return { error: data?.reason ?? 'failed', course, classId: data?.class_id ?? null };
  return { classId: data.class_id, course };
}

import { useAsync } from '../../lib/useAsync';
import { fetchMyClasses } from './classesApi';

// true only when the student is in a class of the given course (no course given: any class). False while loading or on error,
// so the board link never flashes for a student who has none.
export function useMyClassInCourse(courseId) {
  const mine = useAsync(() => fetchMyClasses(), []);
  if (mine.status !== 'ready') return false;
  return (mine.data ?? []).some((c) => !courseId || c.course_id === courseId);
}

// 'personal' when the student's page in that course is a private student's personal page (M12), else 'class';
// null when there is no class in that course; undefined while it is still loading (or failed to load)
export function useMyClassKind(courseId) {
  const mine = useAsync(() => fetchMyClasses(), []);
  if (mine.status !== 'ready') return undefined;
  const c = (mine.data ?? []).find((x) => !courseId || x.course_id === courseId);
  return c ? (c.kind ?? 'class') : null;
}

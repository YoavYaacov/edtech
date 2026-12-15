import { useEffect, useState } from 'react';
import { fetchMyClassCourses } from './chatApi';

// The class ids of one course for the signed-in student, so the chat list and its number show only that course.
// undefined while loading, a Set when ready, null when there is no course (a teacher) or the classes could not load
// (then nothing is hidden rather than everything).
export function useCourseClasses(courseId) {
  const [ids, setIds] = useState(courseId ? undefined : null);
  useEffect(() => {
    if (!courseId) { setIds(null); return undefined; }
    let live = true;
    setIds(undefined);
    Promise.resolve(fetchMyClassCourses()).then(({ data, error }) => {
      if (!live) return;
      setIds(error || !Array.isArray(data) ? null : new Set(data.filter((r) => r.course_id === courseId).map((r) => r.class_id)));
    }, () => { if (live) setIds(null); });
    return () => { live = false; };
  }, [courseId]);
  return ids;
}

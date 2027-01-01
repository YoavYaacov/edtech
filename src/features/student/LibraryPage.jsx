import { Library } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useActiveCourse } from './ActiveCourse';
import PageHeader from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useAuth } from '../auth/AuthProvider';
import { useAsync } from '../../lib/useAsync';
import { fetchLibrary } from './studentApi';
import { fetchStudentLessons } from '../lessons/lessonsApi';
import LessonTreeView, { LessonMark, LessonName } from '../lessons/LessonTreeView';
import { fetchMyLessonViews, freshState } from '../lessons/lessonViews';
import { buildLessonTree } from '../lessons/lessonTree';
import { lessonLibrary as lib, studentMap as m } from '../../i18n/he';
import tree from '../lessons/lessonTree.module.css';
import { useLiveRefresh } from '../../lib/live';

// The library is the topic tree of the subject: each unit is a coloured card, each topic a tile with its lessons.
// A lesson linked to several topics shows once, under their common topic, with the topics as tags. Only lessons open to the student are listed (RLS).
export default function LibraryPage() {
  const { user } = useAuth();
  const { active } = useActiveCourse();
  const q = useAsync(() => fetchLibrary(user.id), [user.id]);
  const lq = useAsync(fetchStudentLessons, []);
  const vq = useAsync(() => fetchMyLessonViews(user.id), [user.id]); // never fails: no data = every lesson not seen yet
  // live updates (M20): a lesson or topic the teacher opens shows at once
  useLiveRefresh(['topics', 'lessons', 'asg'], q.reload);
  useLiveRefresh(['topics', 'lessons'], lq.reload);
  const lessons = (lq.data ?? []).filter((l) => !active || l.course?.id === active.id)
    .map((l) => ({ ...l, topicIds: l.topics.map((x) => x.topic_id) }));
  const subjects = q.status === 'ready'
    ? q.data.subjects.filter((s) => !active || s.id === active.id)
      .map((s) => ({ s, ls: lessons.filter((l) => l.course?.id === s.id) })).filter((g) => g.ls.length > 0)
    : [];
  // the mark of each lesson (M31): not seen yet / opened / completed; a mark this tab just changed animates once
  const renderLesson = (l) => {
    const state = vq.data?.get(l.id) ?? 'new';
    return (
      <li key={l.id} className={tree.item}>
        <Link className={tree.link} to={`/student/lessons/${l.id}`} aria-label={lib.open(l.title, lib.view[state])}>
          <LessonMark state={state} label={lib.view[state]} fresh={freshState(user.id, l.id) === state} />
          <LessonName lesson={l} />
        </Link>
      </li>
    );
  };
  const loading = q.status === 'loading' || lq.status === 'loading' || vq.status === 'loading'; // marks arrive with the list, no flicker
  return (
    <>
      <PageHeader title={m.libraryTitle} subtitle={m.librarySubtitle} />
      {loading && <LoadingState />}
      {!loading && (q.status === 'error' || lq.status === 'error') && (
        <ErrorState message={m.loadError} onRetry={() => { q.reload(); lq.reload(); }} />
      )}
      {q.status === 'ready' && lq.status === 'ready' && (
        subjects.length === 0
          ? <EmptyState icon={Library} tone="lavender" title={m.libraryEmptyTitle} body={m.libraryEmptyBody} />
          : subjects.map(({ s, ls }) => (
            <section key={s.id} aria-label={s.title}>
              {subjects.length > 1 && <h2 className={tree.courseTitle}>{s.title}<span className={tree.courseCount}>{lib.count(ls.length)}</span></h2>}
              <LessonTreeView tree={buildLessonTree(q.data.topics.filter((x) => x.course_id === s.id), ls)} renderLesson={renderLesson}
                looseTitle={lib.looseStudent} storageKey={`student-library:${s.id}`} headingLevel={subjects.length > 1 ? 3 : 2} />
            </section>
          ))
      )}
    </>
  );
}

import { Link } from 'react-router-dom';
import { History, Radio } from 'lucide-react';
import { useAsync } from '../../lib/useAsync';
import { useLiveRefresh } from '../../lib/live';
import { fetchMyClasses } from '../classes/classesApi';
import { fetchLiveList } from './liveApi';
import { whenOf } from './LivePickers';
import { LoadingState } from '../../components/ui/States';
import { live as t } from '../../i18n/he';
import styles from './live.module.css';

// "Live now" for one class (class page): the open lesson with a one-tap join, or a quiet link to the class's past
// live lessons. Read again when the class channel says a live lesson changed (M21 ping 'live').
export function ClassLiveNow({ classId, role }) {
  const list = useAsync(() => fetchLiveList(classId), [classId]);
  useLiveRefresh(['live'], list.reload, { filter: (e) => e.topic === `c:${classId}` });
  const rows = list.data ?? [];
  const open = rows.find((l) => l.status === 'live' || l.status === 'paused');
  const base = role === 'teacher' ? '/teacher/live' : '/student/live';
  if (open) return <LiveNowBar lesson={open} href={`${base}/${open.id}`} label={role === 'teacher' ? t.back : t.join} />;
  if (role !== 'teacher' && rows.length) {
    return (
      <Link className={styles.pastLink} to="/student/board/live"><History size={16} aria-hidden="true" />{t.previous} · {rows.length}</Link>
    );
  }
  return null;
}

// The student's home: an open live lesson in any of the student's classes
export function MyLiveNow() {
  const mine = useAsync(async () => {
    const { data, error } = await fetchMyClasses();
    if (error) return { data: [], error: null };
    const lists = await Promise.all((data ?? []).map((c) => fetchLiveList(c.class_id).then((r) => (r.data ?? []).filter((l) => l.status === 'live' || l.status === 'paused'))));
    return { data: lists.flat(), error: null };
  }, []);
  useLiveRefresh(['live', 'classes'], mine.reload);
  return (mine.data ?? []).map((l) => <LiveNowBar key={l.id} lesson={l} href={`/student/live/${l.id}`} />);
}

// The class's past live lessons (student)
export function StudentLiveHistory({ classId }) {
  const list = useAsync(() => fetchLiveList(classId), [classId]);
  useLiveRefresh(['live'], list.reload, { filter: (e) => e.topic === `c:${classId}` });
  if (list.status === 'loading') return <LoadingState />;
  const rows = list.data ?? [];
  if (!rows.length) return <p className={styles.quiet}>{t.noLessonsStudent}</p>;
  return (
    <ul className={`${styles.card} ${styles.history}`}>
      {rows.map((l) => (
        <li key={l.id} className={styles.hRow}>
          <Link className={styles.hMain} to={`/student/live/${l.id}`}>
            <span className={styles.hTitle}>{t.title(l.title)}</span>
            <span className={styles.hSub}>{whenOf(l)} · {t.examples(l.items)} · {t.status[l.status]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// "Live now": on the class page (teacher and students) and the student's home
export function LiveNowBar({ lesson, href, label = t.join }) {
  return (
    <div className={styles.nowBar} data-st={lesson.status} role="status">
      <span className={styles.liveDot} aria-hidden="true" />
      <span className={styles.nowText}>
        <span className={styles.nowTitle}>{t.title(lesson.title)}</span>
        <span className={styles.hSub}>{lesson.status === 'paused' ? t.status.paused : t.liveNow}</span>
      </span>
      <Link className={styles.nowJoin} to={href} data-testid="live-join"><Radio size={16} aria-hidden="true" />{label}</Link>
    </div>
  );
}

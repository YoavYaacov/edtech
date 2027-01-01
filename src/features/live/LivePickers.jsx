import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useAsync } from '../../lib/useAsync';
import { LoadingState } from '../../components/ui/States';
import { fetchCodeQuestions, fetchCourseQuestions, fetchLiveList } from './liveApi';
import { LangChip } from './workspaceParts';
import { live as t, liveBoard as tb } from '../../i18n/he';
import styles from './live.module.css';

const dayFmt = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit' });
export const whenOf = (l) => { const d = new Date(l.started_at ?? l.created_at); return `${dayFmt.format(d)} · ${timeFmt.format(d)}`; };

// A code question of the course (its starter code only is loaded later, never its solution).
// all: every question of the course (the question shown beside the board / the code, M29).
export function QuestionPick({ courseId, value, onPick, all = false }) {
  const list = useAsync(() => (all ? fetchCourseQuestions(courseId) : fetchCodeQuestions(courseId)), [courseId, all]);
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const s = q.trim();
    return (list.data ?? []).filter((x) => !s || (x.title ?? '').includes(s)).slice(0, 80);
  }, [list.data, q]);
  if (list.status === 'loading') return <LoadingState />;
  if (!(list.data ?? []).length) return <p className={styles.quiet}>{all ? tb.sideNone : t.noQuestions}</p>;
  return (
    <div className={styles.actions} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
      <label style={{ position: 'relative' }}>
        <span className="visually-hidden">{t.searchQuestion}</span>
        <input className={styles.field} value={q} onChange={(e) => setQ(e.target.value)} placeholder={all ? tb.sideSearch : t.searchQuestion} />
        <Search size={16} aria-hidden="true" style={{ position: 'absolute', insetInlineEnd: 12, top: 14, color: 'var(--text-muted)' }} />
      </label>
      <ul className={styles.pickList}>
        {rows.map((x) => (
          <li key={x.id}>
            <button type="button" className={styles.pickRow} aria-pressed={value === x.id} onClick={() => onPick(x)}>
              <span>{x.title || '—'}</span>
              {x.programming_language && <LangChip language={x.programming_language} />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// An earlier lesson of this class (every example comes along)
export function LessonPick({ classId, value, onPick, exclude = null }) {
  const list = useAsync(() => fetchLiveList(classId), [classId]);
  if (list.status === 'loading') return <LoadingState />;
  const rows = (list.data ?? []).filter((l) => l.id !== exclude && l.items > 0);
  if (!rows.length) return <p className={styles.quiet}>{t.noHistory}</p>;
  return (
    <ul className={styles.pickList}>
      {rows.map((l) => (
        <li key={l.id}>
          <button type="button" className={styles.pickRow} aria-pressed={value === l.id} onClick={() => onPick(l)}>
            <span>{t.title(l.title)}</span>
            <span className={styles.hSub}>{whenOf(l)} · {t.examples(l.items)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

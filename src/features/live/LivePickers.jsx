import { useAsync } from '../../lib/useAsync';
import { LoadingState } from '../../components/ui/States';
import { fetchLiveList } from './liveApi';
import { live as t } from '../../i18n/he';
import styles from './live.module.css';

const dayFmt = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit' });
export const whenOf = (l) => { const d = new Date(l.started_at ?? l.created_at); return `${dayFmt.format(d)} · ${timeFmt.format(d)}`; };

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

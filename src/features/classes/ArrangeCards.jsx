import { useState } from 'react';
import { ChartNoAxesColumn, ClipboardList, FolderOpen, Link as LinkIcon, Megaphone, RotateCcw, Users } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import { DragHandle, arrayMove, useDragSort } from '../../components/ui/DragSort';
import { isDefaultOrder } from './classLayout';
import { classEnv as t } from '../../i18n/he';
import styles from './classPage.module.css';

const LOOK = {
  assignments: { icon: ClipboardList, hue: 185 },
  board: { icon: Megaphone, hue: 24 },
  progress: { icon: ChartNoAxesColumn, hue: 150 },
  links: { icon: LinkIcon, hue: 265 },
  files: { icon: FolderOpen, hue: 45 },
  students: { icon: Users, hue: 205 },
};

// The teacher's list for ordering the class page cards (C4, D26): drag by the three-bar handle (mouse or finger;
// ↑/↓ on the focused handle for the keyboard). Every change is applied at once; the page saves it.
export default function ArrangeCards({ order, onChange, busy }) {
  const [said, setSaid] = useState('');
  const sort = useDragSort((_, from, to) => {
    const next = arrayMove(order, from, to);
    onChange(next);
    setSaid(t.arrangeMoved(t.cards[next[to]], to + 1, next.length));
  }, { disabled: busy });

  return (
    <div className={styles.arrange}>
      <p className={styles.quiet}>{t.arrangeHint}</p>
      <ol className={styles.arrangeList} aria-label={t.arrange}>
        {order.map((key, i) => {
          const { icon: Icon, hue } = LOOK[key] ?? LOOK.assignments;
          const title = t.cards[key];
          const it = sort.item('', i);
          return (
            <li key={key} ref={it.ref} data-sort={it['data-sort']} className={`hued ${styles.arrangeRow}`}
              style={{ '--h': hue, ...it.style }} data-testid={`arrange-${key}`}>
              <DragHandle sort={sort} index={i} count={order.length} label={title} disabled={busy} />
              <span className={styles.cardIcon} aria-hidden="true"><Icon size={16} /></span>
              <span className={styles.arrangeTitle}>{title}</span>
            </li>
          );
        })}
      </ol>
      {!isDefaultOrder(order) && (
        <div className={styles.arrangeFoot}>
          <IconButton icon={RotateCcw} label={t.arrangeReset} disabled={busy} onClick={() => { onChange(null); setSaid(t.arrangeReset); }} />
        </div>
      )}
      <p className="visually-hidden" aria-live="polite">{said}</p>
    </div>
  );
}

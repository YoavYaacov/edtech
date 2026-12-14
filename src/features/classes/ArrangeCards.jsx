import { useState } from 'react';
import { ChartNoAxesColumn, ChevronDown, ChevronUp, ClipboardList, FolderOpen, Link as LinkIcon, Megaphone, Menu, RotateCcw, Users } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import { dropKey, isDefaultOrder, moveKey } from './classLayout';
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

// The teacher's list for ordering the class page cards (C4, D26): drag by the three-bar handle, or move with the
// arrows (the accessible way, and the way on touch screens). Every change is applied at once; the page saves it.
export default function ArrangeCards({ order, onChange, busy }) {
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const [said, setSaid] = useState('');

  const apply = (next, key) => {
    if (next === order) return;
    onChange(next);
    setSaid(t.arrangeMoved(t.cards[key], next.indexOf(key) + 1, next.length));
  };

  return (
    <div className={styles.arrange}>
      <p className={styles.quiet}>{t.arrangeHint}</p>
      <ol className={styles.arrangeList} aria-label={t.arrange}>
        {order.map((key, i) => {
          const { icon: Icon, hue } = LOOK[key] ?? LOOK.assignments;
          const title = t.cards[key];
          return (
            <li key={key} className={`hued ${styles.arrangeRow} ${over === key && dragging !== key ? styles.dropTarget : ''} ${dragging === key ? styles.dragged : ''}`}
              style={{ '--h': hue }} data-testid={`arrange-${key}`}
              onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(key); } }}
              onDragLeave={() => setOver((o) => (o === key ? null : o))}
              onDrop={(e) => { e.preventDefault(); if (dragging) apply(dropKey(order, dragging, key), dragging); setDragging(null); setOver(null); }}>
              <span className={styles.handle} draggable={!busy} aria-hidden="true" title={t.dragCard(title)}
                onDragStart={(e) => { setDragging(key); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', key); }}
                onDragEnd={() => { setDragging(null); setOver(null); }}>
                <Menu size={18} />
              </span>
              <span className={styles.cardIcon} aria-hidden="true"><Icon size={16} /></span>
              <span className={styles.arrangeTitle}>{title}</span>
              <span className={styles.arrangeMoves}>
                <IconButton icon={ChevronUp} label={t.moveCardUp(title)} disabled={busy || i === 0} onClick={() => apply(moveKey(order, key, -1), key)} />
                <IconButton icon={ChevronDown} label={t.moveCardDown(title)} disabled={busy || i === order.length - 1} onClick={() => apply(moveKey(order, key, 1), key)} />
              </span>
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

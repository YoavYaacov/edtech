import { useEffect, useRef } from 'react';
import { BookOpen, Check, LayoutList } from 'lucide-react';
import { useTooltip } from './Tooltip';
import styles from './CourseChips.module.css';

export const ALL = 'all';
// Course hues by position, so neighbouring chips always differ ("all" keeps the app lavender). No red at all
// (Yoav tells red from green with difficulty); the check mark shows the choice, never the colour alone.
export const CHIP_HUES = [205, 45, 185, 290, 24, 150];

// A stored course choice for a screen (this device only). A course that no longer exists falls back to `fallback`.
export function readCourseChoice(key, courseIds, fallback = ALL) {
  let v = null;
  try { v = window.localStorage.getItem(key); } catch { /* storage off */ }
  if (v === ALL) return ALL;
  return v && courseIds.includes(v) ? v : fallback;
}
export function saveCourseChoice(key, value) {
  try { window.localStorage.setItem(key, value); } catch { /* storage off */ }
}

// One row of course chips at the top of a list screen ("which course am I looking at"), with "all" first.
// Each course keeps its own pastel hue; the chosen chip is filled and carries a check mark, so the choice is shown
// by shape too, not by colour alone. On a narrow screen the row scrolls sideways instead of wrapping.
//   courses [{ id, title }] · counts Map(courseId → n) · total · value (ALL | courseId) · onChange
export default function CourseChips({ label, allLabel, courses, counts, total, value, onChange, countLabel }) {
  const rowRef = useRef(null);
  // keep the chosen chip in view (a remembered course may sit past the edge of a phone screen)
  useEffect(() => {
    const el = rowRef.current?.querySelector('[aria-checked="true"]');
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [value]);

  const options = [{ id: ALL, title: allLabel, n: total }, ...courses.map((c, i) => ({ id: c.id, title: c.title, n: counts.get(c.id) ?? 0, hue: CHIP_HUES[i % CHIP_HUES.length] }))];

  function onKeyDown(e) {
    const rtl = document.documentElement.dir === 'rtl';
    const step = e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 1 : e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = options.findIndex((o) => o.id === value);
    const next = options[(i + step + options.length) % options.length];
    onChange(next.id);
    rowRef.current?.querySelector(`[data-id="${next.id}"]`)?.focus();
  }

  return (
    <div className={styles.wrap}>
      <div ref={rowRef} role="radiogroup" aria-label={label} className={styles.row} onKeyDown={onKeyDown}>
        {options.map((o) => (
          <Chip key={o.id} option={o} checked={o.id === value} onPick={() => onChange(o.id)} countLabel={countLabel} isAll={o.id === ALL} />
        ))}
      </div>
    </div>
  );
}

function Chip({ option, checked, onPick, countLabel, isAll }) {
  const tip = useTooltip(`${option.title} · ${countLabel(option.n)}`, { rest: { onClick: onPick } });
  const Icon = checked ? Check : isAll ? LayoutList : BookOpen;
  return (
    <button type="button" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1} data-id={option.id}
      className={`hued ${styles.chip}`} data-all={isAll || undefined} data-empty={option.n === 0 || undefined}
      style={isAll ? undefined : { '--h': option.hue }} {...tip.triggerProps}>
      <span className={styles.icon} aria-hidden="true"><Icon size={15} strokeWidth={checked ? 2.6 : 2} /></span>
      <span className={styles.title}>{option.title}</span>
      <span className={styles.count} aria-hidden="true">{option.n}</span>
      <span className="visually-hidden">{countLabel(option.n)}</span>
      {tip.node}
    </button>
  );
}

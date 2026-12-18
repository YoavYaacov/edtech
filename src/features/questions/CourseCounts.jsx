import { useTooltip } from '../../components/ui/Tooltip';
import { unitHue } from '../../lib/topicColors';
import { bankCounts as t } from '../../i18n/he';
import styles from './questions.module.css';

// How many questions each subject holds, as a row of pastel tiles. A tile is also the subject filter: press to show
// only that subject, press again to show all. The tooltip says how many of them are ready to use.
function CourseTile({ course, count, hue, on, onPick }) {
  const tip = useTooltip(t.ready(count.ready, count.total));
  return (
    <li>
      <button type="button" className={`${styles.courseTile} hued`} style={{ '--h': hue }} aria-pressed={on}
        aria-label={`${course.title}: ${t.total(count.total)}. ${t.ready(count.ready, count.total)}`} onClick={() => onPick(course.id)} {...tip.triggerProps}>
        <span className={styles.courseTileNum}>{count.total.toLocaleString('he-IL')}</span>
        <span className={styles.courseTileName}>{course.title}</span>
        {tip.node}
      </button>
    </li>
  );
}

export default function CourseCounts({ courses, counts, selected, onPick }) {
  return (
    <ul className={styles.courseTiles} aria-label={t.label}>
      {courses.map((c, i) => (
        <CourseTile key={c.id} course={c} count={counts.get(c.id) ?? { total: 0, ready: 0 }} hue={unitHue(i)} on={selected === c.id} onPick={onPick} />
      ))}
    </ul>
  );
}

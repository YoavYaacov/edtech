import { GraduationCap } from 'lucide-react';
import { DIFFICULTY_CAP, DIFFICULTY_STARS } from '../../lib/topicColors';
import styles from './DifficultyMark.module.css';

// The decoration beside a difficulty level's name: 1–3 stars, or an academic cap for the two bagrut levels
// (outlined = "רמת בגרות", filled = "בגרות"). Decoration only (aria-hidden): the level's name is what is read out.
export default function DifficultyMark({ value, size = 13 }) {
  const cap = DIFFICULTY_CAP[value];
  if (cap) {
    return (
      <GraduationCap size={size} strokeWidth={2} aria-hidden="true" data-cap={cap}
        className={`${styles.cap} ${cap === 'filled' ? styles.filled : ''}`} />
    );
  }
  const n = DIFFICULTY_STARS[value] ?? 0;
  return n > 0 ? <span className={styles.stars} aria-hidden="true">{'★'.repeat(n)}</span> : null;
}

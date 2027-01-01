import Badge from './Badge';
import DifficultyMark from './DifficultyMark';
import { questionLabels } from '../../i18n/he';
import styles from './DifficultyTag.module.css';

// The difficulty everywhere in the system: the same butter tag, its mark (1–3 stars, or an academic cap for the two
// bagrut levels) and the level's name (the mark is decoration; the name is what is read out).
export default function DifficultyTag({ value }) {
  const known = Boolean(questionLabels.difficulty[value]);
  return (
    <Badge tone="butter">
      {known && <span className={styles.mark}><DifficultyMark value={value} size={12} /> </span>}
      {questionLabels.difficulty[value] ?? '—'}
    </Badge>
  );
}

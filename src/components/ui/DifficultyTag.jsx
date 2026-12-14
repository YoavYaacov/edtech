import Badge from './Badge';
import { DIFFICULTY_STARS } from '../../lib/topicColors';
import { questionLabels } from '../../i18n/he';
import styles from './DifficultyTag.module.css';

// The difficulty everywhere in the system: the same butter tag, 1–4 stars and the level's name
// (the stars are decoration; the name is what is read out).
export default function DifficultyTag({ value }) {
  const n = DIFFICULTY_STARS[value] ?? 0;
  return (
    <Badge tone="butter">
      {n > 0 && <span className={styles.stars} aria-hidden="true">{'★'.repeat(n)} </span>}
      {questionLabels.difficulty[value] ?? '—'}
    </Badge>
  );
}

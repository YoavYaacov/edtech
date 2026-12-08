import Markdown from '../../components/markdown/Markdown';
import { workspace as t } from '../../i18n/he';
import styles from './workspace.module.css';

// Read-only, formatted view of a text answer (after submission or when the assignment is closed).
// Same renderer as the rest of the app (Markdown + math), never the raw source.
export default function AnswerView({ value }) {
  const empty = !value || !value.trim();
  return (
    <div className={styles.answerView} role="group" aria-label={t.yourAnswer} tabIndex={0}>
      {empty ? <p className={styles.answerEmpty}>{t.answerEmpty}</p> : <Markdown>{value}</Markdown>}
    </div>
  );
}

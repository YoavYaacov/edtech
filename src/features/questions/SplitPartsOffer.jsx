import { useMemo, useState } from 'react';
import { Scissors } from 'lucide-react';
import Button from '../../components/ui/Button';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Notice from '../../components/ui/Notice';
import { questionEditor as t } from '../../i18n/he';
import { LETTERS, planSplit } from './splitParts';
import styles from './questions.module.css';

const short = (s, n = 90) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n)}…` : one;
};

function notesLine(notes) {
  const fin = notes.finalAnswer !== 'whole';
  const exp = notes.explanation !== 'whole';
  if (fin && exp) return notes.finalAnswer === 'none' && notes.explanation === 'none' ? '' : t.splitAnswerSplit;
  if (fin) return t.splitAnswerOnly;
  if (exp) return t.splitExplanationOnly;
  return t.splitBothWhole;
}

// Offered only while the question has no parts and its text is written as "א. … ב. …".
// The teacher sees what goes where, and confirms. The editor's own Save writes it.
export default function SplitPartsOffer({ values, onSplit }) {
  const [open, setOpen] = useState(false);
  const plan = useMemo(() => planSplit({
    body_md: values.body_md, final_answer_md: values.final_answer_md, explanation_md: values.explanation_md,
    hints: [values.hint1, values.hint2, values.hint3].filter((h) => typeof h === 'string'),
  }), [values.body_md, values.final_answer_md, values.explanation_md, values.hint1, values.hint2, values.hint3]);

  if (!plan.ok) return null;
  const n = plan.parts.length;
  const line = notesLine(plan.notes);

  return (
    <>
      <Notice tone="info" className={styles.splitOffer}
        action={<Button type="button" variant="secondary" icon={Scissors} onClick={() => setOpen(true)}>{t.splitAction}</Button>}>
        {t.splitFound(n, LETTERS[n - 1])}
      </Notice>
      <ConfirmDialog open={open} title={t.splitTitle(n)} confirmLabel={t.splitConfirm}
        onCancel={() => setOpen(false)}
        onConfirm={() => { setOpen(false); onSplit(plan); }}>
        <ul className={styles.splitPreview}>
          <li><strong>{t.splitStem}:</strong> {plan.stem ? short(plan.stem) : t.splitStemEmpty}</li>
          {plan.parts.map((p, i) => (
            <li key={p.key}>
              <strong>{LETTERS[i]}.</strong> {short(p.body_md)}
              <span className={styles.splitMeta}> · {t.splitHintsN(p.hints.filter((h) => h.trim()).length)}</span>
            </li>
          ))}
        </ul>
        {line && <p className={styles.muted}>{line}</p>}
        {plan.notes.hintsLeft > 0 && <p className={styles.muted}>{t.splitHintsLeft(plan.notes.hintsLeft)}</p>}
        <p className={styles.muted}>{t.splitKeep}</p>
      </ConfirmDialog>
    </>
  );
}

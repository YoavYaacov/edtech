import { useState } from 'react';
import { CheckCircle2, CircleHelp, Eye, Flag, Lock, X } from 'lucide-react';
import Button from '../../components/ui/Button';
import Markdown from '../../components/markdown/Markdown';
import { errors, workspace as t } from '../../i18n/he';
import { fetchFinalAnswer, reportProgress, revealAnswer } from './workspaceApi';
import { lockedNote, reasonText } from './aids';
import styles from './workspace.module.css';

const ICONS = { solved: CheckCircle2, struggling: CircleHelp, gave_up: Flag };

// Four states: not tried (no mark) / solved / struggling / gave up. One click sets, clicking the active one clears.
// Saved immediately (optimistic); a failed save restores the previous state and says so.
export function ProgressReporter({ aqId, state, disabled, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function pick(next) {
    if (busy || disabled) return;
    const target = state === next ? 'not_tried' : next;
    const prev = state ?? null;
    setError(''); setBusy(true);
    onChange(target === 'not_tried' ? null : target);
    const { data, error: err } = await reportProgress(aqId, target);
    setBusy(false);
    if (err || !data?.ok) {
      onChange(prev);
      setError(data?.reason === 'closed_for_work' ? t.closedForWork : t.progressSaveError);
    }
  }
  return (
    <section className={styles.card} aria-labelledby="progress-title">
      <h3 id="progress-title" className={styles.sideTitle}>{t.progressTitle}</h3>
      <div className={styles.progressRow} role="group" aria-label={t.progressTitle}>
        {Object.keys(ICONS).map((k) => {
          const Icon = ICONS[k]; const on = state === k;
          return (
            <button key={k} type="button" className={styles.progressBtn} data-state={k} data-on={on} aria-pressed={on}
              disabled={disabled || busy} onClick={() => pick(k)} title={on ? t.progressClear : t.progressStates[k]}>
              <Icon size={16} aria-hidden="true" />{t.progressStates[k]}{on && <X size={12} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section>
  );
}

// Final answer: an aid of its own (independent of the full solution). Rendered only when the question has one.
export function FinalAnswerPanel({ aq, assignment, content, onRevealed }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!assignment?.kind || !aq.has_final_answer) return null;   // legacy assignments never show it, whatever a row says
  async function reveal() {
    setBusy(true); setError('');
    const { data, error: err } = await revealAnswer(aq.id);
    if (err || !data?.ok) { setBusy(false); return setError(reasonText(data?.reason) ?? errors.generic); }
    const { data: rows, error: e2 } = await fetchFinalAnswer(aq.id);
    setBusy(false);
    if (e2 || !rows?.[0]) return setError(errors.generic);   // revealed but not readable now (policy changed / progress changed)
    onRevealed(rows[0].content_md);
  }
  const note = lockedNote(assignment.answer_visibility);
  return (
    <section className={`${styles.card} ${styles.solution}`} aria-labelledby="final-title">
      <h3 id="final-title" className={styles.sideTitle}><Eye size={18} aria-hidden="true" />{t.finalAnswer}</h3>
      {content != null ? (
        <Markdown>{content}</Markdown>
      ) : assignment.answer_visibility === 'never' ? (
        <p className={styles.muted}><Lock size={14} aria-hidden="true" /> {note}</p>
      ) : (
        <>
          <Button variant="secondary" icon={Eye} loading={busy} onClick={reveal}>{t.revealFinalAnswer}</Button>
          {note && <p className={styles.muted}>{note}</p>}
        </>
      )}
      {error && <p className={styles.muted} role="status">{error}</p>}
    </section>
  );
}

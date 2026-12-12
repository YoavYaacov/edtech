import { useRef, useState } from 'react';
import { CheckCircle2, CircleDashed, CircleHelp as HelpCircle, Eye, Flag, Lock } from 'lucide-react';
import Button from '../../components/ui/Button';
import Markdown from '../../components/markdown/Markdown';
import { errors, workspace as t } from '../../i18n/he';
import { fetchFinalAnswer, reportProgress, revealAnswer } from './workspaceApi';
import { askLabel, lockedNote, reasonText } from './aids';
import styles from './workspace.module.css';

const ICONS = { not_tried: CircleDashed, solved: CheckCircle2, struggling: HelpCircle, gave_up: Flag };
const ORDER = ['not_tried', 'solved', 'struggling', 'gave_up'];

// Self-reported progress as ONE segmented control: all four states always visible, any state reachable in one tap,
// saved at once (no confirmation). Tapping the selected state does nothing. Meaning is carried by icon + text + a heavier
// selected cell, not by colour alone. The database value of "ask the teacher" is still 'struggling' (wording only).
// Optimistic: the newest tap wins; a failed save restores the state the student had before that tap.
export function ProgressReporter({ aqId, state, disabled, onChange, teacherName = null }) {
  const [error, setError] = useState('');
  const seq = useRef(0);
  const current = state ?? 'not_tried';
  async function pick(next) {
    if (disabled || next === current) return;
    const mine = ++seq.current;
    const prev = state ?? null;
    setError('');
    onChange(next === 'not_tried' ? null : next);
    const { data, error: err } = await reportProgress(aqId, next);
    if (mine !== seq.current) return;           // a newer tap already decided the state
    if (err || !data?.ok) {
      onChange(prev);
      setError(data?.reason === 'closed_for_work' ? t.closedForWork : t.progressSaveError);
    }
  }
  const label = (k) => (k === 'struggling' ? askLabel(teacherName) : t.progressStates[k]);
  function onKey(e) {
    const dir = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 1, ArrowUp: -1 }[e.key];   // RTL: the first cell is on the right
    if (!dir) return;
    e.preventDefault();
    const nextKey = ORDER[(ORDER.indexOf(current) + dir + ORDER.length) % ORDER.length];
    pick(nextKey);
    e.currentTarget.querySelector(`[data-state="${nextKey}"]`)?.focus();
  }
  return (
    <div className={styles.reporter}>
      <div className={styles.segmented} role="radiogroup" aria-label={t.progressTitle} onKeyDown={onKey}>
        {ORDER.map((k) => {
          const Icon = ICONS[k]; const on = current === k;
          return (
            <button key={k} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className={styles.seg} data-state={k} data-on={on}
              disabled={disabled} onClick={() => pick(k)}>
              <Icon size={16} aria-hidden="true" /><span>{label(k)}</span>
            </button>
          );
        })}
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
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

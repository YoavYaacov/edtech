import { useId, useRef, useState } from 'react';
import { CheckCircle2, CircleDashed, CircleHelp as HelpCircle, Eye, Flag, Lock } from 'lucide-react';
import Button from '../../components/ui/Button';
import { useTooltip } from '../../components/ui/Tooltip';
import Markdown from '../../components/markdown/Markdown';
import { errors, workspace as t } from '../../i18n/he';
import { fetchFinalAnswer, reportProgress, revealAnswer } from './workspaceApi';
import { askLabel, lockedNote, reasonText } from './aids';
import styles from './workspace.module.css';

const ICONS = { not_tried: CircleDashed, solved: CheckCircle2, struggling: HelpCircle, gave_up: Flag };
const ORDER = ['not_tried', 'solved', 'struggling', 'gave_up'];

// Self-reported progress as ONE sliding toggle: all four states always visible, a thumb that slides to the chosen state.
// Any state is one tap away, or the thumb can be dragged (released on the state under the finger). Saved at once, no
// confirmation; tapping the selected state does nothing. Meaning is carried by icon + text + the thumb, not by colour
// alone. The database value of "ask the teacher" is still 'struggling' (wording only).
// Optimistic: the newest tap wins; a failed save restores the state the student had before that tap.
const DRAG_START_PX = 8;
export function ProgressReporter({ aqId, state, disabled, onChange, teacherName = null }) {
  const [error, setError] = useState('');
  const [dragIdx, setDragIdx] = useState(null);
  const seq = useRef(0);
  const track = useRef(null);
  const drag = useRef(null);
  const swallowClickUntil = useRef(0);
  const current = state ?? 'not_tried';
  const idx = dragIdx ?? ORDER.indexOf(current);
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
  // the state under a horizontal position on the track (RTL aware)
  function indexAt(clientX) {
    const el = track.current; const r = el?.getBoundingClientRect();
    if (!r || !r.width) return null;
    const rtl = getComputedStyle(el).direction === 'rtl';
    const frac = rtl ? (r.right - clientX) / r.width : (clientX - r.left) / r.width;
    return Math.min(ORDER.length - 1, Math.max(0, Math.floor(frac * ORDER.length)));
  }
  function onPointerDown(e) {
    if (disabled || (e.button ?? 0) > 0) return;
    drag.current = { id: e.pointerId, x: e.clientX, moved: false };
  }
  function onPointerMove(e) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved) {
      if (Math.abs(e.clientX - d.x) < DRAG_START_PX) return;   // a tap, not a drag
      d.moved = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    const i = indexAt(e.clientX);
    if (i != null) setDragIdx(i);
  }
  function endDrag(e, commit) {
    const d = drag.current; drag.current = null;
    if (!d || !d.moved) return;
    const i = commit ? indexAt(e.clientX) : null;
    setDragIdx(null);
    swallowClickUntil.current = Date.now() + 400;   // the click that follows a drag is not a second choice
    if (i != null) pick(ORDER[i]);
  }
  function onClickCapture(e) {
    if (Date.now() < swallowClickUntil.current) { swallowClickUntil.current = 0; e.preventDefault(); e.stopPropagation(); }
  }
  return (
    <div className={styles.reporter}>
      <div ref={track} className={styles.slider} role="radiogroup" aria-label={t.progressTitle} aria-disabled={disabled || undefined}
        data-dragging={dragIdx != null || undefined} onKeyDown={onKey} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={(e) => endDrag(e, true)} onPointerCancel={(e) => endDrag(e, false)} onClickCapture={onClickCapture}>
        <span className={styles.thumb} data-at={ORDER[idx]} style={{ '--i': idx }} aria-hidden="true" />
        {ORDER.map((k, i) => {
          const Icon = ICONS[k]; const on = current === k;
          return (
            <button key={k} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className={styles.seg} data-state={k}
              data-on={idx === i} disabled={disabled} onClick={() => pick(k)}>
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
export function FinalAnswerPanel({ aq, assignment, content, onRevealed, met = false }) {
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
  const note = lockedNote(assignment.answer_visibility, met);
  return (
    <section className={`${styles.card} ${styles.solution}`} aria-labelledby="final-title">
      <h3 id="final-title" className={styles.sideTitle}><Eye size={18} aria-hidden="true" />{t.finalAnswer}</h3>
      {content != null ? (
        <Markdown>{content}</Markdown>
      ) : assignment.answer_visibility === 'never' ? (
        <p className={styles.muted}><Lock size={14} aria-hidden="true" /> {note}</p>
      ) : (
        <RevealButton note={note} loading={busy} onClick={reveal}>{t.revealFinalAnswer}</RevealButton>
      )}
      {error && <p className={styles.muted} role="status">{error}</p>}
    </section>
  );
}

// A reveal button that is still waiting for its condition (e.g. "opens after the assignment is submitted"): a small lock
// instead of the eye, and the explanation in a tooltip rather than a line of text under it. Pressing it still asks the
// server (which decides), so a refusal shows the reason once, under the button.
export function RevealButton({ note, loading, onClick, children }) {
  const noteId = useId();
  const tip = useTooltip(note ?? '', { disabled: !note, rest: { onClick } });
  return (
    <>
      <Button variant="secondary" icon={note ? Lock : Eye} loading={loading}
        aria-describedby={note ? noteId : undefined} {...tip.triggerProps}>{children}</Button>
      {note && <span id={noteId} hidden>{note}</span>}
      {tip.node}
    </>
  );
}

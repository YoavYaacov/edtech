import { useState } from 'react';
import { CircleHelp, Flag } from 'lucide-react';
import { flagged, panelMode } from './progressModel';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { fetchProgress, reopenSubmission, teacherSubmitForStudent } from './assignmentsApi';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Notice from '../../components/ui/Notice';
import { useAsync } from '../../lib/useAsync';
import { assignments as t, errors, review as rv } from '../../i18n/he';
import styles from './assignments.module.css';
import ProgressGrid from './ProgressGrid';
import { useLiveRefresh } from '../../lib/live';

function FlagGroup({ title, Icon, kind, items }) {
  if (items.length === 0) return null;
  return (
    <div className={styles.flagGroup} data-report={kind}>
      <h4 className={styles.flagTitle}><Icon size={14} aria-hidden="true" />{title}</h4>
      <ul className={styles.diffList}>
        {items.slice(0, 5).map((x) => (
          <li key={x.id}><strong>{rv.questionN(x.index)}{x.title ? ` · ${x.title}` : ''}</strong>
            <span className={styles.diffNums}>{t.flagCount(x.names.length)}: {x.names.join(', ')}</span></li>
        ))}
      </ul>
      {items.length > 5 && <p className={styles.muted}>{t.moreQuestions(items.length - 5)}</p>}
    </div>
  );
}

// Compact overview + navigation only (UX fix 1, decision 72).
// Reading answers, reviewing and feedback happen on the review screen, reached
// only through "בדיקות" (queue) or a direct cell shortcut here — no generic,
// param-less review-screen entry point (decision 75; step 0 of Phase 5).
// M22: the teacher can return a whole-assignment submission for correction while the assignment still takes work
// and no feedback was started on it. The server checks all of this again (reopen_submission).
export function assignmentTakesReopen(a, now = Date.now()) {
  if (!a || a.kind !== 'submission' || a.status !== 'published' || a.closed_at) return false;
  return !(a.due_at && a.allow_late_submission === false && new Date(a.due_at).getTime() < now);
}

export default function ProgressPanel({ questions, students, assignmentId, assignment, submittedAt = {}, recipientInfo = {}, onReopened }) {
  const mode = panelMode(assignment);
  const [reopening, setReopening] = useState(null); // the student whose submission is being returned
  const [resubmitting, setResubmitting] = useState(null); // M25: the student whose reopened submission is being submitted
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { tone, text }
  const aqIds = questions.map((q) => q.id);
  const q = useAsync(() => fetchProgress(aqIds), [aqIds.join(',')]);
  // live updates (M20): a student's mark or submission shows at once
  useLiveRefresh(['progress', 'notify'], q.reload, { filter: (e) => !e.a || e.a === assignmentId, delay: 500 });

  if (q.status === 'loading') return <section className={styles.panel}><LoadingState /></section>;
  if (q.status === 'error') return <section className={styles.panel}><ErrorState message={errors.generic} onRetry={q.reload} /></section>;

  const { answers, reveals, submittedAnswerIds } = q.data;
  const reports = q.data.reports ?? [];
  const flags = mode === 'legacy' || mode === 'minimal' ? { ask: [], gaveUp: [] } : flagged(questions, students, reports);
  const reportOf = (sid, aqId) => reports.find((r) => r.student_id === sid && r.assignment_question_id === aqId)?.state ?? 'none';
  const submitted = new Set(submittedAnswerIds);
  const answerOf = (sid, aqId) => answers.find((a) => a.student_id === sid && a.assignment_question_id === aqId);
  const revealsOf = (sid, aqId) => reveals.filter((r) => r.student_id === sid && r.assignment_question_id === aqId);
  const reviewStarted = new Set(q.data.reviewStartedStudentIds ?? []);
  const takesReopen = assignmentTakesReopen(assignment);
  const canReopenOf = (sid) => takesReopen && !reviewStarted.has(sid);

  async function confirmReopen() {
    const s = reopening;
    setBusy(true);
    const { data, error } = await reopenSubmission(assignmentId, s.id);
    setBusy(false); setReopening(null);
    const F = t.grid.reopenFailed;
    if (error || !data?.ok) setNote({ tone: 'error', text: F[data?.reason] ?? F.generic });
    else setNote({ tone: 'success', text: t.grid.reopenDone(s.full_name) });
    q.reload(); onReopened?.();
  }

  // M25: a reopened submission the student did not send again goes in with the answers as they are now
  const canResubmitOf = (sid) => Boolean(recipientInfo[sid]?.reopenedAt) && !submittedAt[sid]
    && assignment?.kind === 'submission' && ['published', 'closed'].includes(assignment?.status);
  async function confirmResubmit() {
    const s = resubmitting;
    setBusy(true);
    const { data, error } = await teacherSubmitForStudent(assignmentId, s.id);
    setBusy(false); setResubmitting(null);
    const F = t.grid.resubmitFailed;
    if (error || !data?.ok) setNote({ tone: 'error', text: F[data?.reason] ?? F.generic });
    else setNote({ tone: 'success', text: t.grid.resubmitDone(s.full_name) });
    q.reload(); onReopened?.();
  }

  return (
    <section className={styles.panel} aria-labelledby="progress-title">
      <div className={styles.panelHead}>
        <h2 id="progress-title" className={styles.panelTitle}>{t.progress}</h2>
        <span className={styles.headLinks}>
          <button type="button" className={styles.linkBtn} onClick={q.reload}>{t.refresh}</button>
        </span>
      </div>
      {mode === 'minimal' && <p className={styles.muted} role="note">{t.minimalTracking}</p>}
      {mode === 'progress_only' && <p className={styles.muted}>{t.progressOnlyNote}</p>}
      {(mode === 'progress_only' || mode === 'with_answers') && (
        <div className={styles.difficulty} aria-labelledby="diff-title">
          <h3 id="diff-title" className={styles.subTitle}>{t.difficultiesTitle}</h3>
          {flags.ask.length === 0 && flags.gaveUp.length === 0 ? <p className={styles.muted}>{t.difficultiesNone}</p> : (
            <>
              <FlagGroup title={t.askGroup} Icon={CircleHelp} kind="struggling" items={flags.ask} />
              <FlagGroup title={t.gaveUpGroup} Icon={Flag} kind="gave_up" items={flags.gaveUp} />
            </>
          )}
        </div>
      )}
      {note && <Notice tone={note.tone} autoHideMs={6000} key={note.text}>{note.text}</Notice>}
      {mode !== 'minimal' && answers.length === 0 && reveals.length === 0 && reports.length === 0 && <p className={styles.muted}>{t.progressEmpty}</p>}
      {mode !== 'minimal' && (
        <ProgressGrid questions={questions} students={students} mode={mode} assignmentId={assignmentId}
          answerOf={answerOf} revealsOf={revealsOf} reportOf={reportOf} submitted={submitted}
          submittedAtOf={(sid) => submittedAt[sid] ?? null}
          canReopenOf={canReopenOf} onReopen={(s) => { setNote(null); setReopening(s); }}
          infoOf={(sid) => recipientInfo[sid] ?? {}} canResubmitOf={canResubmitOf} onResubmit={(s) => { setNote(null); setResubmitting(s); }} />
      )}
      {reopening && (
        <ConfirmDialog open title={t.grid.reopenTitle(reopening.full_name)} body={t.grid.reopenBody}
          confirmLabel={t.grid.reopenConfirm} busy={busy} onConfirm={confirmReopen} onCancel={() => setReopening(null)} />
      )}
      {resubmitting && (
        <ConfirmDialog open title={t.grid.resubmitTitle(resubmitting.full_name)} body={t.grid.resubmitBody}
          confirmLabel={t.grid.resubmitConfirm} busy={busy} onConfirm={confirmResubmit} onCancel={() => setResubmitting(null)} />
      )}
    </section>
  );
}

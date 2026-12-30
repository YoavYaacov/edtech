import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import BackLink from '../../components/ui/BackLink';
import { CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, Clock, Eye, FilePen, Lightbulb, Pencil, RotateCcw, RotateCw, Send, SkipForward, Sparkles, Square, Timer } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Select from '../../components/ui/Select';
import { ErrorState, LoadingState } from '../../components/ui/States';
import CodeEditor from '../../components/code/CodeEditor';
import Markdown from '../../components/markdown/Markdown';
import { AssignmentQuestionImages, AssignmentSolutionImages } from '../../components/media/QuestionImages';
import FeedbackForm, { isReady } from './FeedbackForm';
import {
  fetchReference, fetchReviewData, fetchSnapshots, getAiBatch, getCachedAiReview, runAiBatch, sendFeedbackToStudent, stopAiBatch, subscribeAiReview,
} from './reviewApi';
import { studentSignals, summarize } from './aiSignals';
import { AI_TONE, AiSignalsChip, AiSummaryChip, AnswerReplay } from './AiSignals';
import { useAsync } from '../../lib/useAsync';
import { useTooltip } from '../../components/ui/Tooltip';
import { activityStats } from './activityStats';
import { aiReview as ait, aiSignalsText as ais, answerActivity as at, errors, formatDateTime, languages, nav, questionLabels as L, release as rl, review as t, workspace as wt } from '../../i18n/he';

const STATE_ICON = { none: CircleDashed, in_progress: Pencil, pending: Clock, pending_draft: FilePen, reviewed: CheckCircle2, returned: RotateCcw };
import styles from './review.module.css';
import Notice from '../../components/ui/Notice';
import { scrollToY } from '../../lib/scrollRoot';

const STATE_TONE = { none: 'neutral', in_progress: 'butter', pending: 'peach', pending_draft: 'lavender', reviewed: 'mint', returned: 'sky' };

// Derived state (approved Phase 4 state machine; no state column).
export function cellState(answer, subs, localDraft) {
  if (!answer) return 'none';
  if (answer.status === 'draft') return subs.length ? 'returned' : 'in_progress';
  const latest = subs[subs.length - 1];
  if (latest?.feedback?.released_at) return 'reviewed';
  return latest?.feedback || localDraft ? 'pending_draft' : 'pending';
}

export default function ReviewPage() {
  const { assignmentId } = useParams();
  const q = useAsync(() => fetchReviewData(assignmentId), [assignmentId]);
  // lives outside the view, so a reload after release does not erase it
  const [flash, setFlash] = useState('');
  if (q.status === 'loading') return <LoadingState />;
  if (q.status === 'error') return <ErrorState message={errors.generic} onRetry={q.reload} />;
  if (!q.data) return <ErrorState message={t.notFound}><Link to="/teacher/assignments">{nav.assignments}</Link></ErrorState>;
  // key: a reload remounts the view with fresh server data
  return <ReviewView key={q.data.submissions.length + ':' + assignmentId} data={q.data} reload={q.reload} flash={flash} setFlash={setFlash} />;
}

function initialForms(data) {
  const notes = new Map(data.notes.map((n) => [n.feedback_id, n.note_md]));
  const forms = {};
  for (const s of data.submissions) {
    const f = s.feedback;
    forms[s.id] = {
      // ret is derived from verdict alone (Round 6 Production fix, section 6:
      // "לתיקון" IS the decision to return) — recomputed here too, not read
      // from f.return_for_revision, so a draft saved before this change
      // self-corrects the moment it's reopened rather than staying stale.
      values: {
        verdict: f?.verdict ?? '', message: f?.message_md ?? '', ret: f?.verdict === 'needs_fix',
        note: f ? notes.get(f.id) ?? '' : '',
        tags: data.marks.filter((m) => m.submission_id === s.id).map((m) => m.mistake_tag_id),
      },
      server: null, saved: Boolean(f),
    };
  }
  return forms;
}

function ReviewView({ data, reload, flash, setFlash }) {
  const { assignment, questions, students } = data;
  const [params, setParams] = useSearchParams();
  // Form state per submission lives here, built at creation time (decision 36 lesson):
  // switching student/question never loses a draft or shows an older one.
  const [forms, setForms] = useState(() => initialForms(data));
  const [conflict, setConflict] = useState('');
  const [nextMsg, setNextMsg] = useState('');
  const flushRef = useRef(null); // flush() of the open feedback form
  const [send, setSend] = useState(null); // { ids, count, withReturn, studentName } | { error, studentName }
  const [sendBusy, setSendBusy] = useState(false);
  // M18: AI-use signals, computed here from data already loaded; snapshots (for the replay and tool 7) per student
  const [snaps, setSnaps] = useState({}); // studentId → rows | 'error'
  const aqIdsKey = questions.map((x) => x.id).join(',');

  const answerOf = (sid, aqId) => data.answers.find((a) => a.student_id === sid && a.assignment_question_id === aqId);
  const subsOf = (answer) => (answer ? data.submissions.filter((s) => s.answer_id === answer.id) : []);
  const stateOf = (sid, aqId) => {
    const ans = answerOf(sid, aqId);
    const subs = subsOf(ans);
    return cellState(ans, subs, subs.length && forms[subs[subs.length - 1].id]?.saved);
  };

  // all (student, question) pairs in display order; pending first as default selection
  const pairs = students.flatMap((s) => questions.map((qq, i) => ({ sid: s.id, qi: i })));
  const isPending = (p) => ['pending', 'pending_draft'].includes(stateOf(p.sid, questions[p.qi].id));
  const firstPending = pairs.find(isPending);
  const studentId = params.get('student') ?? firstPending?.sid ?? students[0]?.id;
  // opened for a student (e.g. from the queue) without a question → that student's first pending question
  const firstPendingOfStudent = pairs.find((p) => p.sid === studentId && isPending(p));
  const qi = Math.min(Math.max(Number(params.get('q') ?? ((firstPendingOfStudent?.qi ?? 0) + 1)) - 1, 0), Math.max(questions.length - 1, 0));
  // Round 6, section G: the two prev/next question buttons (only those two —
  // the student selector and question chips keep their current scroll
  // position) scroll back to the top after navigating, since the grid below
  // keeps its scroll offset across a param change otherwise and can land the
  // teacher mid/end of the new question instead of its start.
  const go = (sid, index, opts = {}) => {
    setNextMsg(''); setFlash(''); setParams({ student: sid, q: String(index + 1) });
    if (opts.scrollTop) scrollToY(0, 'smooth');
  };

  function goNextPending() {
    const cur = pairs.findIndex((p) => p.sid === studentId && p.qi === qi);
    const ordered = [...pairs.slice(cur + 1), ...pairs.slice(0, Math.max(cur, 0))];
    const next = ordered.find(isPending);
    if (next) go(next.sid, next.qi); else setNextMsg(t.noPending);
  }

  const shownStudentId = students.find((s) => s.id === studentId)?.id ?? students[0]?.id;
  useEffect(() => {
    if (!shownStudentId || snaps[shownStudentId]) return;
    let alive = true;
    fetchSnapshots(aqIdsKey ? aqIdsKey.split(',') : [], shownStudentId).then(({ data: rows, error }) => {
      if (alive) setSnaps((m) => ({ ...m, [shownStudentId]: error ? 'error' : rows ?? [] }));
    });
    return () => { alive = false; };
  }, [shownStudentId, aqIdsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const signalCache = useMemo(() => new Map(), [data, snaps]);
  const signalsFor = (sid) => {
    if (!signalCache.has(sid)) {
      const rows = Array.isArray(snaps[sid]) ? snaps[sid] : null;
      signalCache.set(sid, studentSignals(data, sid, rows));
    }
    return signalCache.get(sid);
  };

  if (assignment.status === 'draft') return <ErrorState message={t.draftAssignment}><Link to={`/teacher/assignments/${assignment.id}`}>{t.back}</Link></ErrorState>;
  if (!students.length || !questions.length) return <ErrorState message={t.noStudents}><Link to={`/teacher/assignments/${assignment.id}`}>{t.back}</Link></ErrorState>;

  const aq = questions[qi];
  const student = students.find((s) => s.id === studentId) ?? students[0];
  const answer = answerOf(student.id, aq.id);
  const subs = subsOf(answer);
  const signals = signalsFor(student.id);
  const summary = summarize([...signals.values()]);

  // Student × Assignment readiness (decisions 1+2): every submission of this
  // student currently awaiting the teacher's action (latest attempt, submitted,
  // not yet released — exactly the 'pending'/'pending_draft' cellState cases)
  // must be ready before anything can be sent; no partial send. "Ready" mirrors
  // FeedbackForm's own isReady(), over the same live forms state its per-question
  // indicator already reads — not a new source of truth, and no round trip to
  // the server needed to know it, since it only reflects what is on screen.
  const studentPendingSubs = questions
    .map((qq) => {
      const ans = answerOf(student.id, qq.id);
      const qSubs = subsOf(ans);
      const st = cellState(ans, qSubs, qSubs.length && forms[qSubs[qSubs.length - 1].id]?.saved);
      return st === 'pending' || st === 'pending_draft' ? qSubs[qSubs.length - 1] : null;
    })
    .filter(Boolean);
  // mirrors private.release_block_reason's own 'closed_no_return' block, so the
  // send never walks into a doomed all-or-nothing failure over something we can
  // already see from here (Return-for-revision interaction check, decision 5).
  const subSendState = (sub) => {
    const v = forms[sub.id]?.values;
    if (!v || !isReady(v)) return 'not_ready';
    if (v.ret && assignment.status !== 'published') return 'blocked_closed';
    return 'ready';
  };
  const sendStates = studentPendingSubs.map(subSendState);
  const totalPending = studentPendingSubs.length;
  const readyCount = sendStates.filter((s) => s === 'ready').length;
  const blockedCount = sendStates.filter((s) => s === 'blocked_closed').length;
  const allSendable = totalPending > 0 && readyCount === totalPending;

  // Send to student (decisions 1-3, 7-8): flush the open draft, then release
  // EXACTLY this student's currently-ready set in one atomic call, reusing the
  // existing all-or-nothing release_ready_feedback (decision 67) — no new RPC.
  async function askSend() {
    const ids = studentPendingSubs.filter((s, i) => sendStates[i] === 'ready').map((s) => s.id);
    const withReturn = studentPendingSubs.filter((s, i) => sendStates[i] === 'ready' && forms[s.id].values.ret).length;
    setSendBusy(true);
    setFlash('');
    if (flushRef.current) await flushRef.current();
    setSendBusy(false);
    setSend({ ids, count: ids.length, withReturn, studentName: student.full_name });
  }
  async function confirmSend() {
    setSendBusy(true);
    const { data: r, error } = await sendFeedbackToStudent(assignment.id, send.ids);
    setSendBusy(false);
    if (error) return setSend({ error: errors.generic, studentName: send.studentName });
    if (!r.ok) return setSend({ error: r.reason === 'stale' ? rl.sendStale : errors.generic, studentName: send.studentName });
    const name = send.studentName;
    setSend(null);
    setFlash(rl.sendDone(name, r.released, r.returned));
    reload();
  }

  return (
    <div className={styles.page}>
      <BackLink to={`/teacher/assignments/${assignment.id}`} className={styles.backLink}>{t.back}</BackLink>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{t.title}</h1>
          <p className={styles.muted}>{assignment.title} · {assignment.course?.title}</p>
        </div>
        <div className={styles.headerActions}>
          <AiBatchBar assignmentId={assignment.id} ids={pendingSubmissionIds(data)} />
          <Button variant="secondary" icon={SkipForward} onClick={goNextPending}>{t.nextPending}</Button>
        </div>
      </header>
      {flash && <Notice tone="success" autoHideMs={6000}>{flash}</Notice>}
      {nextMsg && <p className={styles.info} role="status">{nextMsg}</p>}
      {conflict && <p className={styles.warning} role="alert">{conflict}</p>}

      <nav className={styles.navBar} aria-label={t.title}>
        <div className={styles.studentSelect}>
          <Select label={t.student} value={student.id} onChange={(e) => go(e.target.value, qi)}
            options={students.map((s) => ({ value: s.id, label: s.full_name }))} />
          {summary && <AiSummaryChip summary={summary} />}
        </div>
        <div className={styles.qChips}>
          {questions.map((x, i) => {
            const st = stateOf(student.id, x.id);
            return (
              <button key={x.id} type="button" onClick={() => go(student.id, i)} title={`${x.title} – ${t.states[st]}`}
                className={`${styles.qChip} ${i === qi ? styles.qChipOn : ''}`} data-state={st} aria-current={i === qi ? 'step' : undefined}
                aria-label={`${t.questionN(x.label ?? i + 1)}: ${t.states[st]}`}>
                {(() => { const Icon = STATE_ICON[st]; return <Icon size={14} aria-hidden="true" />; })()}
                <span>{t.questionN(x.label ?? i + 1)}</span>
                {['medium', 'high'].includes(signals.get(x.id)?.level) && (
                  <span className={styles.aiDot} data-tone={AI_TONE[signals.get(x.id).level]} role="img" aria-label={ais.questionDot(ais.levels[signals.get(x.id).level])} />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <div className={styles.grid}>
        <div className={styles.mainCol}>
          <QuestionPanel aq={aq} />
          <SubmissionPanel key={`${student.id}:${aq.id}`} aq={aq} answer={answer} subs={subs}
            reveals={data.reveals.filter((r) => r.student_id === student.id && r.assignment_question_id === aq.id)}
            activity={(data.activity ?? []).find((r) => r.student_id === student.id && r.assignment_question_id === aq.id) ?? null}
            signal={signals.get(aq.id) ?? null}
            snapshots={Array.isArray(snaps[student.id]) ? snaps[student.id].filter((x) => x.assignment_question_id === aq.id) : null}
            studentId={student.id} forms={forms} setForms={setForms} data={data}
            registerFlush={(f) => { flushRef.current = f; }}
            onDone={(msg) => { setFlash(msg); reload(); }}
            onConflict={(reason) => { setConflict(`${t.conflict}${reason ? ` (${reason})` : ''}`); reload(); }} />
          <div className={styles.navRow}>
            {qi > 0 ? (
              <Button variant="secondary" icon={ChevronRight} onClick={() => go(student.id, qi - 1, { scrollTop: true })}>{t.prevQuestion}</Button>
            ) : <span />}
            {qi < questions.length - 1 && (
              <Button variant="secondary" onClick={() => go(student.id, qi + 1, { scrollTop: true })}>
                {t.nextQuestion}<ChevronLeft size={18} aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Round 6, section F: the send box moves here, after the work area /
          last question — the teacher works top-to-bottom and only wants to
          send once done, with no need to scroll back up. */}
      {totalPending > 0 && (
        <div className={styles.sendBox}>
          <span className={allSendable ? styles.readyOk : styles.readyNo} role="status">
            {allSendable ? <CheckCircle2 size={16} aria-hidden="true" /> : <Clock size={16} aria-hidden="true" />}
            {rl.sendReadiness(readyCount, totalPending)}
          </span>
          {blockedCount > 0 && (
            <p className={styles.warning} role="alert">{rl.sendBlockedClosed(blockedCount)}</p>
          )}
          <Button icon={Send} onClick={askSend} disabled={!allSendable || sendBusy} loading={sendBusy}>
            {rl.sendButton(student.full_name)}
          </Button>
        </div>
      )}

      {send && !send.error && (
        <ConfirmDialog open title={rl.sendConfirmTitle(send.studentName, send.count)}
          body={(
            <span className={styles.bulkList}>
              <span>{rl.sendConfirmBody}</span>
              {send.withReturn > 0 && <span>{rl.bulkWithReturn(send.withReturn)}</span>}
            </span>
          )}
          confirmLabel={rl.sendConfirmAction} cancelLabel={rl.close} busy={sendBusy}
          onConfirm={confirmSend} onCancel={() => setSend(null)} />
      )}
      {send?.error && (
        <ConfirmDialog open title={rl.sendTitle} body={send.error} confirmLabel={null} cancelLabel={rl.close}
          onCancel={() => { setSend(null); reload(); }} />
      )}
    </div>
  );
}

// The latest submission of every answer that waits for the teacher (all students, all questions):
// submitted, not yet released — the 'pending' / 'pending_draft' cells.
export function pendingSubmissionIds(data) {
  const ids = [];
  for (const a of data.answers) {
    if (a.status === 'draft') continue;
    const subs = data.submissions.filter((x) => x.answer_id === a.id);
    const latest = subs[subs.length - 1];
    if (latest && !latest.feedback?.released_at) ids.push(latest.id);
  }
  return ids;
}

// One click: an AI proposal for every waiting answer, so moving between answers never waits for Gemini.
// Proposals only — nothing is saved, chosen or sent (the card's explicit buttons still do that).
export function AiBatchBar({ assignmentId, ids }) {
  const [, refresh] = useReducer((x) => x + 1, 0);
  useEffect(() => subscribeAiReview(refresh), []);
  const total = ids.length;
  const ok = ids.filter((id) => getCachedAiReview(id)).length;
  const b = getAiBatch(assignmentId);
  const running = Boolean(b?.running);
  const missing = total - ok;
  let tone = 'lavender';
  let tip = ait.batch.running(ok, total);
  if (running && b.waiting) { tone = 'butter'; tip = ait.batch.waiting(ok, total); }
  else if (!running && missing === 0) { tone = 'mint'; tip = ait.batch.done(total); }
  else if (!running && b?.fatal) { tone = 'peach'; tip = ait.batch.fatal; }
  else if (!running && b?.stopped) tip = ait.batch.stopped(ok, total);
  else if (!running && b && missing > 0) { tone = 'peach'; tip = ait.batch.partial(ok, total, missing); }
  else if (!running) tip = ait.batch.some(ok, total);
  const pillTip = useTooltip(tip);
  if (!total) return null;
  const showPill = running || ok > 0 || Boolean(b);
  return (
    <div className={styles.aiBatch} data-testid="ai-batch">
      {showPill && (
        <span className={styles.aiBatchPill} data-tone={tone} tabIndex={0} aria-label={tip} {...pillTip.triggerProps}>
          {missing === 0 && !running ? <CheckCircle2 size={15} aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" data-spin={running && !b.waiting} />}
          <span dir="ltr">{ait.batch.count(ok, total)}</span>
          {running && <span className={styles.aiBatchFill} style={{ width: `${Math.round((ok / total) * 100)}%` }} aria-hidden="true" />}
          {pillTip.node}
        </span>
      )}
      {running && <IconButton icon={Square} label={ait.batch.stop} onClick={() => stopAiBatch(assignmentId)} />}
      {!running && missing > 0 && (
        <IconButton icon={b && !b.stopped ? RotateCw : Sparkles} variant="secondary"
          label={!b ? ait.batch.start(missing) : b.stopped ? ait.batch.resume : ait.batch.retryFailed(missing)}
          onClick={() => runAiBatch(assignmentId, ids)} />
      )}
    </div>
  );
}

function QuestionPanel({ aq }) {
  const [refOpen, setRefOpen] = useState(false);
  const ref = useAsync(() => (refOpen ? fetchReference(aq.id) : Promise.resolve({ data: null, error: null })), [refOpen, aq.id]);
  return (
    <section className={styles.card} aria-labelledby="q-title">
      <details open className={styles.details}>
        <summary><span id="q-title" className={styles.cardTitle}>{t.question}: {aq.stem?.title ?? aq.title}</span></summary>
        <div className={styles.badges}><Badge tone="sky">{L.questionType[aq.question_type]}</Badge>{aq.question_type !== 'text' && aq.programming_language && <Badge tone="lavender"><span dir="ltr">{languages[aq.programming_language] ?? aq.programming_language}</span></Badge>}</div>
        {aq.stem && (
          <>
            <Markdown>{aq.stem.body_md}</Markdown>
            <AssignmentQuestionImages aqId={aq.stem.id} />
          </>
        )}
        {aq.stem ? (
          <div className={styles.partBox}>
            <p className={styles.partHead}>
              <span>{wt.partN(aq.partName)}</span>
              {aq.points != null && <span className={styles.muted}>{wt.points(aq.points)}</span>}
            </p>
            <Markdown>{aq.body_md}</Markdown>
            <AssignmentQuestionImages aqId={aq.id} />
          </div>
        ) : (
          <>
            <Markdown>{aq.body_md}</Markdown>
            <AssignmentQuestionImages aqId={aq.id} />
          </>
        )}
      </details>
      <details className={styles.details} onToggle={(e) => setRefOpen(e.currentTarget.open)}>
        <summary><span className={styles.cardSubTitle}>{t.reference}</span></summary>
        {ref.status === 'loading' && refOpen && <LoadingState />}
        {ref.data && (
          <div className={styles.refBody}>
            {ref.data.hints.length > 0 && (
              <div>
                <p className={styles.fieldLabel}>{t.hintsTitle}</p>
                {ref.data.hints.map((h) => <div key={h.level} className={styles.hintBox}><Markdown>{h.content_md}</Markdown></div>)}
              </div>
            )}
            {!ref.data.solution && <p className={styles.muted}>{t.referenceEmpty}</p>}
            {ref.data.solution?.solution_code?.trim() && (
              <CodeEditor value={ref.data.solution.solution_code} readOnly minHeight="60px" language={aq.programming_language || 'java'} label={t.reference} />
            )}
            {ref.data.solution?.explanation_md?.trim() && <Markdown>{ref.data.solution.explanation_md}</Markdown>}
            {ref.data.solution && <AssignmentSolutionImages aqId={aq.id} />}
          </div>
        )}
      </details>
    </section>
  );
}

// M15 work-process time for the teacher, followed by the M18 AI-signals chip (children). The paste counts moved into
// the AI-signals panel, where they are shown by source.
function ActivityLine({ stats, children }) {
  const timeTip = useTooltip(at.timeTip);
  const time = stats ? at.time(stats.span, stats.active) : null;
  if (!time && !children) return null;
  return (
    <div className={styles.revealLine} data-testid="activity-line">
      {time && (
        <span className={styles.activityChip} tabIndex={0} {...timeTip.triggerProps}>
          <Timer size={15} aria-hidden="true" /> {time}{stats.earlier ? ` (${at.earlier})` : ''}
        </span>
      )}
      {children}
      {timeTip.node}
    </div>
  );
}

function SubmissionPanel({ aq, answer, subs, reveals, activity, signal, snapshots, studentId, forms, setForms, data, onConflict, registerFlush, onDone }) {
  const [selected, setSelected] = useState(subs.length ? subs[subs.length - 1].id : null);
  const sub = subs.find((s) => s.id === selected);
  const hintReveals = reveals.filter((r) => r.kind === 'hint');
  const byTeacher = hintReveals.filter((r) => r.revealed_by !== studentId).length;
  const solution = reveals.find((r) => r.kind === 'solution');
  const [replay, setReplay] = useState(false);
  const isLatestSub = sub && sub.id === subs[subs.length - 1]?.id;

  return (
    <div className={styles.subGrid}>
      <section className={styles.card} aria-labelledby="ans-title">
        <h2 id="ans-title" className={styles.cardTitle}>{t.answer}</h2>
        <p className={styles.revealLine}>
          {aq.hint_count > 0 && <span><Lightbulb size={15} aria-hidden="true" /> {t.hintsUsed(hintReveals.length, aq.hint_count, byTeacher)}</span>}
          {aq.has_solution && <span><Eye size={15} aria-hidden="true" /> {solution ? t.solutionSeen(formatDateTime(solution.revealed_at)) : t.solutionNotSeen}</span>}
        </p>
        {subs.length === 0 ? (
          // nothing submitted yet: the teacher still sees what the student wrote so far (Yoav 30.12, "לראות מה הוא ענה")
          answer?.content?.trim() ? (
            <>
              <p className={styles.muted}>{t.draftNotSubmitted(answer.draft_saved_at ? formatDateTime(answer.draft_saved_at) : '')}</p>
              {aq.question_type === 'code'
                ? <CodeEditor value={answer.content} readOnly minHeight="140px" language={aq.programming_language || 'java'} label={t.answer} />
                : <div className={styles.textAnswer}><Markdown>{answer.content}</Markdown></div>}
            </>
          ) : <p className={styles.muted}>{t.noSubmission}</p>
        ) : (
          <>
            <div className={styles.tabs} role="tablist">
              {subs.map((s) => (
                <button key={s.id} type="button" role="tab" aria-selected={s.id === selected}
                  className={s.id === selected ? styles.tabOn : ''} onClick={() => setSelected(s.id)}>
                  {t.attempt(s.attempt_number)}
                </button>
              ))}
            </div>
            {sub && (
              <>
                <p className={styles.muted}>{t.submittedAt}: {formatDateTime(sub.submitted_at)}</p>
                <ActivityLine stats={activityStats(activity, sub)}>
                  {isLatestSub && <AiSignalsChip result={signal} activity={activity} canReplay={Boolean(snapshots?.length)}
                    replayOpen={replay} onReplay={() => setReplay((v) => !v)} />}
                </ActivityLine>
                {replay && isLatestSub && (
                  <AnswerReplay snapshots={snapshots} starter={aq.starter_code ?? ''} final={sub.content}
                    isCode={aq.question_type === 'code'} language={aq.programming_language || 'java'} />
                )}
                {/* while the replay is open it shows the answer itself (its last step is the submission) */}
                {replay && isLatestSub ? null : aq.question_type === 'code'
                  ? <CodeEditor value={sub.content} readOnly minHeight="140px" language={aq.programming_language || 'java'} label={t.answer} />
                  : <div className={styles.textAnswer}><Markdown>{sub.content}</Markdown></div>}
              </>
            )}
            {answer?.status === 'draft' && <p className={styles.info}>{t.workingOnNext(subs.length + 1)}</p>}
          </>
        )}
      </section>

      {sub && forms[sub.id] && (
        <FeedbackForm key={sub.id} submission={sub} initial={forms[sub.id].values} server={forms[sub.id].server}
          tags={data.tags} topics={data.topics} solutionSeen={Boolean(solution)}
          isLatest={sub.id === subs[subs.length - 1].id} answerStatus={answer?.status} assignmentStatus={data.assignment.status}
          registerFlush={registerFlush} onDone={onDone}
          onChange={(values) => setForms((m) => ({ ...m, [sub.id]: { ...m[sub.id], values } }))}
          onSaved={(raw) => setForms((m) => ({ ...m, [sub.id]: { ...m[sub.id], server: raw, saved: true } }))}
          onConflict={onConflict} />
      )}
    </div>
  );
}

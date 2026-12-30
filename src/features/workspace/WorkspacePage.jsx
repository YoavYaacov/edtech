import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAdoptCourse } from '../student/ActiveCourse';
import BackLink from '../../components/ui/BackLink';
import { CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, CircleHelp, Clock, Flag, Eye, Lightbulb, Lock, Pencil, Send } from 'lucide-react';
import Button from '../../components/ui/Button';
import IconButton from '../../components/ui/IconButton';
import Badge from '../../components/ui/Badge';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { ErrorState, LoadingState } from '../../components/ui/States';
import CodeEditor from '../../components/code/CodeEditor';
import { findCodeIssues } from '../../components/code/codeChecks';
import Markdown from '../../components/markdown/Markdown';
import { AssignmentQuestionImages, AssignmentSolutionImages } from '../../components/media/QuestionImages';
import MarkdownField from '../../components/markdown/MarkdownField';
import { answerEditorFor } from './answerMode';
import AnswerView from './AnswerView';
import { useAsync } from '../../lib/useAsync';
import { submitQuestions } from './submitFlow';
import { useAutosave } from './useAutosave';
import { fetchHints, fetchSolution, fetchWorkspace, recordAnswerActivity, recordAnswerSnapshot, revealHint, revealSolution, saveAnswer, submitAnswer, submitAssignmentRpc } from './workspaceApi';
import { useAnswerActivity } from './useAnswerActivity';
import { FinalAnswerPanel, ProgressReporter, RevealButton } from './Aids';
import { askLabel, hasAnswerBox, isNewModel, lockedNote, progressStats, reasonText, usesAssignmentSubmit, visibilityMet } from './aids';
import { errors, formatDateTime, formatTime, languages, questionLabels as L, studentFeedback as sf, verdictLabels, workspace as t } from '../../i18n/he';
import { VERDICTS } from '../review/VerdictPicker';
import styles from './workspace.module.css';
import { scrollToY } from '../../lib/scrollRoot';

// Java run button (CheerpJ): its own chunk, loaded only on assignments where the teacher allowed running.
const RunPanel = lazy(() => import('../coderun/RunPanel'));
import { structureQuestions, unitLabel } from '../../lib/questionParts';

const answerState = (a) => (!a ? 'none' : a.status === 'submitted' ? 'submitted' : 'draft');

// Round 6 Production fix (section 4): per-question-type readiness for the
// assignment-level submit action, based on how the student actually answers
// each type in this UI (code → CodeEditor seeded from starter_code; text and
// tracing → the same plain textarea, no starter text) — never on whether the
// verdict/content is "correct", only on whether the student did anything.
// Line-ending/trailing-whitespace differences from starter_code alone must
// not count as a real change (normalized before comparing).
function normalizeCode(s) {
  return (s ?? '').replace(/\r\n/g, '\n').trim();
}
export function isQuestionAnswered(q, answer) {
  const content = answer?.content ?? '';
  if (!content.trim()) return false; // nothing typed at all, regardless of type
  if (q.question_type === 'code') return normalizeCode(content) !== normalizeCode(q.starter_code);
  return true; // text / tracing: any non-empty content counts
}

// Loads the data, then mounts the view. The view builds its state from the
// loaded data at creation time, so no render ever sees an empty answer map.
// (Root cause of the autosave bug: the map used to be filled in a useEffect
// AFTER the first render, and the editor had already initialised itself from
// the starter code.)
export default function WorkspacePage() {
  const { assignmentId } = useParams();
  const ws = useAsync(() => fetchWorkspace(assignmentId), [assignmentId]);
  useAdoptCourse(ws.data?.assignment?.course_id);

  if (ws.status === 'loading') return <LoadingState />;
  if (ws.status === 'error') return <ErrorState message={errors.generic} onRetry={ws.reload} />;
  if (!ws.data) return <ErrorState message={t.notFound}><Link to="/student">{t.back}</Link></ErrorState>;
  return <WorkspaceView key={assignmentId} data={ws.data} />;
}

function initialAnswers(rows) {
  const a = {};
  for (const x of rows) {
    a[x.assignment_question_id] = { content: x.content, serverContent: x.content, status: x.status, submitted_at: x.submitted_at, exists: true };
  }
  return a;
}
function groupHints(rows) {
  const h = {};
  for (const x of rows) (h[x.assignment_question_id] ??= []).push(x);
  return h;
}

function WorkspaceView({ data }) {
  const [params, setParams] = useSearchParams();
  const [answers, setAnswers] = useState(() => initialAnswers(data.answers));   // aqId → { content, serverContent, status, … }
  const [hints, setHints] = useState(() => groupHints(data.hints));             // aqId → [{ level, content_md }]
  const [finals, setFinals] = useState({});                                     // aqId → final-answer text (only once revealed and readable)
  const [progress, setProgress] = useState(() => Object.fromEntries((data.progress ?? []).map((x) => [x.assignment_question_id, x.state])));
  const [mySubmittedAt, setMySubmittedAt] = useState(data.mySubmittedAt ?? null);
  const [partial, setPartial] = useState(null);                                  // { answered, total } while confirming a partial submission
  const [solutions, setSolutions] = useState(() => Object.fromEntries(data.solutions.map((x) => [x.assignment_question_id, x])));
  // per question: number of attempts + released feedback of the latest attempt (step 4 minimum)
  const [reviews, setReviews] = useState(() => {
    const byAnswer = new Map(data.answers.map((x) => [x.id, x.assignment_question_id]));
    const m = {};
    for (const s of data.submissions ?? []) {
      const aqId = byAnswer.get(s.answer_id);
      const cur = m[aqId] ?? { attempts: 0, feedback: null };
      if (s.attempt_number >= cur.attempts) {
        const f = Array.isArray(s.feedback) ? s.feedback[0] : s.feedback;
        m[aqId] = { attempts: s.attempt_number, feedback: f?.released_at ? f : null };
      }
    }
    return m;
  });

  const { assignment } = data;
  // M8: a question with parts is one step; each part is answered on its own (units). Without parts, unit = question.
  const { questions: tops, units: questions } = useMemo(() => structureQuestions(data.questions), [data.questions]);
  const n = tops.length;
  const index = Math.min(Math.max(Number(params.get('q') || 1), 1), Math.max(n, 1)) - 1;
  const top = tops[index];
  const partIndex = top?.parts.length ? Math.min(Math.max(Number(params.get('p') || 1), 1), top.parts.length) - 1 : null;
  const aq = top?.parts.length ? top.parts[partIndex] : top;
  const unitIndex = aq ? questions.findIndex((u) => u.id === aq.id) : -1;
  const withParts = tops.some((q) => q.parts.length > 0);
  const newModel = isNewModel(assignment);
  const answerBox = hasAnswerBox(assignment);
  const assignmentSubmit = usesAssignmentSubmit(assignment);
  const closed = assignment.status === 'closed' || (assignmentSubmit && !!mySubmittedAt);
  // A submitted assignment is locked too, but it was not "closed" by the teacher: say "submitted", not "closed".
  const closedBySubmit = assignment.status !== 'closed' && assignmentSubmit && !!mySubmittedAt;
  const stats = progressStats(questions, progress);
  const metState = { assignmentSubmitted: !!mySubmittedAt, questionSubmitted: answers[aq?.id]?.status === 'submitted', solved: progress[aq?.id] === 'solved' };
  const unitTotal = questions.length;
  const submittedCount = questions.filter((q) => answers[q.id]?.status === 'submitted').length;
  // M17: an assignment submitted as a whole waits until every unit (question, or each part) carries a mark:
  // solved / gave up / ask the teacher. The server refuses too (reason 'unmarked'); this only explains it first.
  const unmarked = assignmentSubmit && newModel ? questions.filter((u) => !progress[u.id]) : [];
  const needMarksText = t.submitNeedMarks(askLabel(data.teacherName ?? null));
  // Round 6 Production fix (section 5): the two prev/next buttons below (only
  // those two — the stepper's own question buttons keep their scroll
  // position) scroll back to the top after navigating, matching the
  // already-accepted behavior on the teacher's ReviewPage.
  const go = (i, opts = {}) => {
    setParams(opts.part != null ? { q: String(i + 1), p: String(opts.part + 1) } : { q: String(i + 1) }, { replace: false });
    if (opts.scrollTop) scrollToY(0, 'smooth');
  };
  // the dock arrows walk through units: the next part, then the next question
  // the arrows say "part" when they stay inside the same question
  const samePart = (u) => Boolean(u?.parentRow && aq?.parentRow && u.parentRow.id === aq.parentRow.id);
  const goUnit = (ui) => {
    const u = questions[ui]; if (!u) return;
    go(u.number - 1, { part: u.parentRow ? u.partIndex : null, scrollTop: true });
  };
  // state of one unit on the stepper, and of a question with parts (all parts together)
  const unitStep = (u) => {
    const base = answerBox ? answerState(answers[u.id]) : (progress[u.id] ? 'submitted' : 'none');
    return answerBox ? (base === 'submitted' && reviews[u.id]?.feedback ? 'reviewed' : base)
      : ({ solved: 'reviewed', struggling: 'draft', gave_up: 'draft' }[progress[u.id]] ?? 'none');
  };
  const stepOf = (q) => {
    if (!q.parts.length) return unitStep(q);
    const st = q.parts.map(unitStep);
    if (st.every((x) => x === 'reviewed')) return 'reviewed';
    if (st.every((x) => x === 'reviewed' || x === 'submitted')) return 'submitted';
    return st.some((x) => x !== 'none') ? 'draft' : 'none';
  };

  const patchAnswer = (id, patch) => setAnswers((m) => ({ ...m, [id]: { ...(m[id] ?? {}), ...patch } }));

  // Gentle code check before submitting (codeChecks.js): lists places that may need a fix (unclosed brackets, a
  // probably missing ";"), each one takes the student to that line. It never blocks: "submit anyway" goes on.
  const [codeCheck, setCodeCheck] = useState(null);   // { items: [{ unit, line, kind, ch, text }], next }
  const [codeMarks, setCodeMarks] = useState({});     // unit id → the issues shown in its editor, until it is edited
  const [codeFocus, setCodeFocus] = useState(null);   // { id, line, n }
  const issueText = (it) => (it.kind === 'semicolon' ? t.codeIssue.semicolon : t.codeIssue[it.kind](it.ch));
  function withCodeCheck(next) {
    const items = [];
    for (const u of questions) {
      if (u.question_type !== 'code' || answers[u.id]?.status === 'submitted' || !isQuestionAnswered(u, answers[u.id])) continue;
      for (const it of findCodeIssues(answers[u.id]?.content)) items.push({ unit: u, ...it, text: issueText(it) });
    }
    if (!items.length) return next();
    const marks = {};
    for (const it of items) (marks[it.unit.id] ??= []).push({ line: it.line, ch: it.ch, text: it.text });
    setCodeMarks(marks);
    setCodeCheck({ items: items.slice(0, 8), next });
  }
  function showIssue(it) {
    setCodeCheck(null);
    // no scroll-to-top here: the editor scrolls the flagged line into view itself
    go(it.unit.number - 1, { part: it.unit.parentRow ? it.unit.partIndex : null });
    setCodeFocus((f) => ({ id: it.unit.id, line: it.line, n: (f?.n ?? 0) + 1 }));
  }

  // Round 6, section B: submission is one assignment-level action, not one
  // per question — writing/autosave (below, per question) is unchanged.
  // "Ready to submit" = a draft (never-submitted, or reset to draft by a
  // return-for-revision) with non-empty content; a closed assignment has
  // nothing to submit. registerFlush per question lets the assignment-level
  // action flush the latest keystrokes of every question it's about to
  // submit, the same pattern ReviewPage/FeedbackForm already use for the
  // Student × Assignment "send feedback" action.
  const flushRefs = useRef({}); // aqId → flush()
  const [submitState, setSubmitState] = useState(null); // { confirming, ids, count, busy, error }
  const [submitFlash, setSubmitFlash] = useState('');
  // Production fix (section 3+4): the box must always render at the bottom of
  // an open assignment — the earlier version rendered nothing at all whenever
  // there was not yet at least one ready question, which is indistinguishable
  // from "the button is missing". "Remaining" = not yet submitted (already-
  // submitted questions are done and never block enabling); "answered" uses
  // isQuestionAnswered above, per question type.
  const remainingQuestions = closed ? [] : questions.filter((q) => answers[q.id]?.status !== 'submitted');
  const answeredRemaining = remainingQuestions.filter((q) => isQuestionAnswered(q, answers[q.id]));
  const allAnswered = remainingQuestions.length > 0 && answeredRemaining.length === remainingQuestions.length;
  const submittableIds = answeredRemaining.map((q) => q.id);

  // new model, kind 'submission': one server-side action. Partial work needs an explicit confirmation; drafts are flushed first.
  // Every answered question is submitted first (submit_answer → answer_submissions), and only then the assignment.
  // Without that step the teacher's review queue and feedback (both built on answer_submissions) never saw a
  // "submission" assignment: submit_assignment only stamps submitted_at and then locks the questions.
  async function doSubmitMine(confirmPartial, checked = false) {
    setSubmitFlash('');
    if (unmarked.length) return setSubmitFlash(needMarksText);
    if (!checked) return withCodeCheck(() => doSubmitMine(confirmPartial, true));
    for (const q of questions) await flushRefs.current[q.id]?.();
    const isDone = (q) => answers[q.id]?.status === 'submitted' || isQuestionAnswered(q, answers[q.id]);
    const answered = questions.filter(isDone).length;
    if (!confirmPartial && answered < questions.length) return setPartial({ answered, total: questions.length });
    const ids = questions.filter((q) => answers[q.id]?.status !== 'submitted' && isQuestionAnswered(q, answers[q.id])).map((q) => q.id);
    const failedIds = await submitQuestions(ids, {
      flush: (aqId) => flushRefs.current[aqId]?.(),
      submit: submitAnswer,
      onSubmitted: (aqId) => {
        patchAnswer(aqId, { status: 'submitted', submitted_at: new Date().toISOString() });
        setReviews((m) => ({ ...m, [aqId]: { attempts: (m[aqId]?.attempts ?? 0) + 1, feedback: null } }));
      },
    });
    if (failedIds.length) return setSubmitFlash(errors.generic);
    const { data: r, error: err } = await submitAssignmentRpc(assignment.id, confirmPartial);
    if (err) return setSubmitFlash(errors.generic);
    if (r?.ok) { setMySubmittedAt(r.submitted_at ?? new Date().toISOString()); return setSubmitFlash(t.submittedMine); }
    if (r?.reason === 'partial_needs_confirm') return setPartial({ answered: r.answered, total: r.total });
    if (r?.reason === 'unmarked') return setSubmitFlash(needMarksText);
    setSubmitFlash(r?.reason === 'closed' ? t.closedForWork : errors.generic);
  }

  function askSubmitAssignment() {
    setSubmitFlash('');
    withCodeCheck(() => setSubmitState({ confirming: true, ids: submittableIds, count: submittableIds.length }));
  }

  async function confirmSubmitAssignment() {
    setSubmitState((s) => ({ ...s, busy: true }));
    const failedIds = await submitQuestions(submitState.ids, {
      flush: (aqId) => flushRefs.current[aqId]?.(),
      submit: submitAnswer,
      onSubmitted: (aqId) => {
        patchAnswer(aqId, { status: 'submitted', submitted_at: new Date().toISOString() });
        setReviews((m) => ({ ...m, [aqId]: { attempts: (m[aqId]?.attempts ?? 0) + 1, feedback: null } }));
      },
    });
    if (failedIds.length) {
      setSubmitState({ error: t.submitAssignmentPartialError });
    } else {
      setSubmitState(null);
      setSubmitFlash(t.submitAssignmentDone);
    }
  }

  return (
    <div className={styles.page}>
      <BackLink to="/student" className={styles.backLink}>{t.back}</BackLink>

      <header className={styles.header}>
        <div className={styles.headerText}>
          <h1 className={styles.title}>{assignment.title}</h1>
          <p className={styles.meta}>
            {assignment.course?.title}
            {assignment.due_at && <> · {formatDateTime(assignment.due_at)}</>}
          </p>
        </div>
        <div className={styles.progressBox} aria-label={t.progress(submittedCount, unitTotal)}>
          <span className={styles.progressText}>{answerBox ? t.progress(submittedCount, unitTotal) : t.progressStats(stats.tried, stats.solved, stats.total)}</span>
          <span className={styles.progressTrack}><span className={`${styles.progressFill} motion-fill`} style={{ width: `${unitTotal ? ((answerBox ? submittedCount : stats.solved) / unitTotal) * 100 : 0}%` }} /></span>
        </div>
      </header>

      {closed && <p className={styles.closedBanner} role="status"><Lock size={16} aria-hidden="true" />{closedBySubmit ? t.submittedBanner : t.closedBanner}</p>}

      {assignment.instructions_md?.trim() && (
        <details className={styles.instructions}>
          <summary>{t.instructions}</summary>
          <Markdown>{assignment.instructions_md}</Markdown>
        </details>
      )}

      <nav className={styles.stepper} aria-label={t.questionOf(index + 1, n)}>
        {tops.map((q, i) => {
          // Feedback now arrives Student × Assignment, not per question (Step 5),
          // so within the assignment the student needs a clear per-question signal
          // of which ones already have feedback to look at (decision 6) — a plain
          // 'submitted' no longer implies "nothing more to see here".
          // M8: a question with parts shows the state of all its parts together.
          const st = stepOf(q);
          const Icon = !answerBox && !q.parts.length ? ({ solved: CheckCircle2, struggling: CircleHelp, gave_up: Flag }[progress[q.id]] ?? CircleDashed)
            : st === 'reviewed' ? CheckCircle2 : st === 'submitted' ? Clock : st === 'draft' ? Pencil : CircleDashed;
          return (
            <button key={q.id} type="button" onClick={() => go(i)} data-state={st}
              className={`${styles.step} ${i === index ? styles.stepCurrent : ''}`}
              aria-current={i === index ? 'step' : undefined} title={q.title}>
              <span className={styles.stepNum}>{i + 1}</span>
              <Icon size={14} aria-hidden="true" />
              <span className="visually-hidden">{q.title}{q.parts.length ? ` – ${t.partsCount(q.parts.length)}` : ''}{answerBox && st === 'reviewed' ? ` – ${t.stepReviewed}` : ''}{!answerBox && !q.parts.length && progress[q.id] ? ` – ${t.progressStates[progress[q.id]]}` : ''}</span>
            </button>
          );
        })}
      </nav>

      {aq && (
        <div className={styles.grid}>
          <main className={styles.mainCol}>
            <section className={styles.card} aria-labelledby="q-title">
              <p className={styles.eyebrow}>{t.questionOf(index + 1, n)}</p>
              <h2 id="q-title" className={styles.qTitle}>{top.title}</h2>
              <div className={styles.badges}><Badge tone="sky">{L.questionType[top.question_type]}</Badge>{top.question_type !== 'text' && top.programming_language && <Badge tone="lavender"><span dir="ltr">{languages[top.programming_language] ?? top.programming_language}</span></Badge>}</div>
              <Markdown>{top.body_md}</Markdown>
              <AssignmentQuestionImages aqId={top.id} />
              {top.parts.length > 0 && (
                <PartTabs parts={top.parts} current={partIndex} stateOf={unitStep}
                  onPick={(j) => go(index, { part: j })} />
              )}
              {top.parts.length > 0 && (
                <div className={styles.partBody} id="part-body" role="tabpanel" aria-label={t.partN(aq.partName)}>
                  <p className={styles.partHead}>
                    <span className={styles.partName}>{t.partN(aq.partName)}</span>
                    {aq.points != null && <span className={styles.muted}>{t.points(aq.points)}</span>}
                  </p>
                  <Markdown>{aq.body_md}</Markdown>
                  <AssignmentQuestionImages aqId={aq.id} />
                </div>
              )}
            </section>

            {answerBox ? <AnswerEditor key={aq.id} aq={aq} course={assignment.course} answer={answers[aq.id]} closed={closed} review={reviews[aq.id]}
              allowRun={assignment.allow_code_run === true}
              onChange={(content) => { patchAnswer(aq.id, { content }); if (codeMarks[aq.id]) setCodeMarks((m) => { const c = { ...m }; delete c[aq.id]; return c; }); }}
              issues={codeMarks[aq.id] ?? null} focus={codeFocus?.id === aq.id ? codeFocus : null}
              onSaved={(content) => patchAnswer(aq.id, { serverContent: content, exists: true })}
              registerFlush={(f) => { flushRefs.current[aq.id] = f; }} /> : <p className={styles.muted}>{t.progressOnlyHint}</p>}

          </main>

          <aside className={styles.sideCol}>
            {newModel && (
              <ProgressReporter aqId={aq.id} state={progress[aq.id] ?? null} disabled={closed} teacherName={data.teacherName ?? null}
                onChange={(st) => setProgress((m) => { const c = { ...m }; if (st) c[aq.id] = st; else delete c[aq.id]; return c; })} />
            )}
            <HintsPanel aq={aq} assignment={assignment} revealed={hints[aq.id] ?? []}
              onRevealed={(list) => setHints((m) => ({ ...m, [aq.id]: list }))} />
            <FinalAnswerPanel aq={aq} assignment={assignment} content={finals[aq.id] ?? null}
              met={visibilityMet(assignment.answer_visibility, metState)}
              onRevealed={(c) => setFinals((m) => ({ ...m, [aq.id]: c }))} />
            {!solutions[aq.id] && (
              <SolutionPanel aq={aq} assignment={assignment} submitted={answers[aq.id]?.status === 'submitted'} solution={null}
                met={visibilityMet(assignment.solution_visibility, metState)}
                onRevealed={(sol) => setSolutions((m) => ({ ...m, [aq.id]: sol }))} />
            )}
          </aside>
        </div>
      )}

      {aq && solutions[aq.id] && (
        <SolutionPanel aq={aq} assignment={assignment} submitted solution={solutions[aq.id]} wide onRevealed={() => {}} />
      )}

      {submitFlash && <p className={styles.success} role="status">{submitFlash}</p>}
      {/* Batch 18: one floating bar at the bottom of the viewport — question
          navigation and the assignment-level submit action are always in reach
          while only the question area scrolls (long statements and, later,
          diagrams can be as tall as they need). Round 6, section B still
          holds: there is exactly one submit action for the whole assignment,
          present for every open assignment (disabled with an explanation until
          every remaining question is answered), never per question. */}
      {aq && (
        <div className={styles.dock} role="region" aria-label={t.dockLabel}>
          <div className={styles.dockNav}>
            <IconButton variant="secondary" icon={ChevronRight} label={samePart(questions[unitIndex - 1]) ? t.prevPart : t.prev} disabled={unitIndex <= 0}
              onClick={() => goUnit(unitIndex - 1)} />
            <span className={styles.dockCount}>{t.questionOf(index + 1, n)}{aq?.parentRow ? ` · ${t.partN(aq.partName)}` : ''}</span>
            <IconButton variant="secondary" icon={ChevronLeft} label={samePart(questions[unitIndex + 1]) ? t.nextPart : t.next} disabled={unitIndex >= questions.length - 1}
              onClick={() => goUnit(unitIndex + 1)} />
          </div>

          {!closed && answerBox && !assignmentSubmit && (
            <div className={styles.dockSubmit}>
              {remainingQuestions.length === 0 ? (
                <span className={styles.readyOk} role="status">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  {t.submitAssignmentAllSent}
                </span>
              ) : (
                <>
                  <span className={allAnswered ? styles.readyOk : styles.readyNo} role="status">
                    {allAnswered ? <CheckCircle2 size={16} aria-hidden="true" /> : <Clock size={16} aria-hidden="true" />}
                    <span className={styles.readyLong}>{withParts ? t.submitAssignmentReadinessParts(answeredRemaining.length, remainingQuestions.length) : t.submitAssignmentReadiness(answeredRemaining.length, remainingQuestions.length)}</span>
                    <span className={styles.readyShort} aria-hidden="true">{answeredRemaining.length}/{remainingQuestions.length}</span>
                  </span>
                  {!allAnswered && <span id="submit-need-all" className="visually-hidden">{t.submitAssignmentNeedAll}</span>}
                  <Button icon={Send} onClick={askSubmitAssignment} disabled={!allAnswered}
                    title={allAnswered ? undefined : t.submitAssignmentNeedAll}
                    aria-describedby={allAnswered ? undefined : 'submit-need-all'}>{t.submitAssignmentButton}</Button>
                </>
              )}
            </div>
          )}
          {assignmentSubmit && (
            <div className={styles.dockSubmit}>
              {mySubmittedAt ? (
                <span className={styles.readyOk} role="status"><CheckCircle2 size={16} aria-hidden="true" />{t.submittedMine} · {formatDateTime(mySubmittedAt)}</span>
              ) : (
                <>
                  {unmarked.length > 0 && (
                    <span className={styles.readyNo} role="status">
                      <span className={styles.readyLong}>{t.unmarkedLead}</span><span className={styles.readyShort} aria-hidden="true">{t.unmarkedLeadShort}</span>
                      <span className={styles.unmarkedChips}>
                        {unmarked.slice(0, 3).map((u) => (
                          <button key={u.id} type="button" className={styles.unmarkedChip} title={t.unmarkedChip(unitLabel(u))}
                            aria-label={t.unmarkedChip(unitLabel(u))} onClick={() => goUnit(questions.indexOf(u))}>{unitLabel(u)}</button>
                        ))}
                        {unmarked.length > 3 && <span className={styles.unmarkedMore} aria-hidden="true">+{unmarked.length - 3}</span>}
                      </span>
                      <span id="submit-need-marks" className="visually-hidden">{needMarksText}</span>
                    </span>
                  )}
                  <Button icon={Send} disabled={assignment.status === 'closed' || unmarked.length > 0}
                    title={unmarked.length ? needMarksText : t.submitMine} aria-describedby={unmarked.length ? 'submit-need-marks' : undefined}
                    className={styles.dockSubmitBtn} onClick={() => doSubmitMine(false)}>
                    <span className={styles.readyLong}>{t.submitMine}</span><span className={styles.readyShort} aria-hidden="true">{t.submitMineShort}</span>
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {partial && (
        <ConfirmDialog open title={t.submitMine} body={t.submitPartialBody(partial.answered, partial.total)} confirmLabel={t.submitMine}
          onConfirm={() => { setPartial(null); doSubmitMine(true, true); }} onCancel={() => setPartial(null)} />
      )}

      {codeCheck && (
        <ConfirmDialog open title={t.codeCheckTitle} body={t.codeCheckBody} confirmLabel={t.codeCheckSubmit} cancelLabel={t.codeCheckFix}
          onConfirm={() => { const next = codeCheck.next; setCodeCheck(null); next(); }} onCancel={() => setCodeCheck(null)}>
          <ul className={styles.codeIssues}>
            {codeCheck.items.map((it, k) => (
              <li key={k}>
                <button type="button" className={styles.codeIssue} onClick={() => showIssue(it)}>
                  <span className={styles.codeIssueChip} dir="ltr" aria-hidden="true">{it.ch} ?</span>
                  <span className={styles.codeIssueText}>
                    <span className={styles.codeIssueWhere}>{t.codeCheckWhere(unitLabel(it.unit), it.line)}</span>
                    <span>{it.text}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </ConfirmDialog>
      )}

      {submitState?.confirming && (
        <ConfirmDialog open busy={submitState.busy} title={t.submitAssignmentTitle} body={t.submitAssignmentBody(submitState.count)}
          confirmLabel={submitState.busy ? t.submitAssignmentSending : t.submitAssignmentAction}
          onConfirm={confirmSubmitAssignment} onCancel={() => setSubmitState(null)} />
      )}
      {submitState?.error && (
        <ConfirmDialog open title={t.submitAssignmentTitle} body={submitState.error} confirmLabel={null}
          onCancel={() => setSubmitState(null)} />
      )}
    </div>
  );
}

// M8: the parts of one question, as a row of small tabs (א, ב, ג …) with each part's own state icon
function PartTabs({ parts, current, stateOf, onPick }) {
  const ICON = { reviewed: CheckCircle2, submitted: Clock, draft: Pencil, none: CircleDashed };
  return (
    <div className={styles.partTabs} role="tablist" aria-label={t.partsLabel}>
      {parts.map((p, j) => {
        const st = stateOf(p);
        const Icon = ICON[st] ?? CircleDashed;
        return (
          <button key={p.id} type="button" role="tab" aria-selected={j === current} aria-controls="part-body"
            data-state={st} className={`${styles.partTab} ${j === current ? styles.partTabCurrent : ''}`}
            title={`${t.partN(p.partName)} – ${t.partStates[st]}`} aria-label={`${t.partN(p.partName)}: ${t.partStates[st]}`} onClick={() => onPick(j)}>
            <span>{p.partName}</span>
            <Icon size={13} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

export function AnswerEditor({ aq, course, answer, closed, review, onChange, onSaved, registerFlush, issues = null, focus = null, allowRun = false }) {
  const submitted = answer?.status === 'submitted';
  const readOnly = submitted || closed;
  const isCode = aq.question_type === 'code';
  const isMath = answerEditorFor(aq, course) === 'math';
  // A new code answer starts from the starter code; nothing is stored until the student types.
  const initial = answer?.content ?? (isCode ? aq.starter_code ?? '' : '');
  const serverValue = answer?.serverContent ?? initial;
  const [value, setValue] = useState(initial);

  const { status, savedAt, flush } = useAutosave({
    value, serverValue, enabled: !readOnly,
    save: (v) => saveAnswer(aq.id, v),
    onSaved: (v) => onSaved(v),
  });

  const { onPaste: onActivityPaste, flush: flushActivity } = useAnswerActivity({
    aqId: aq.id, enabled: !readOnly, report: recordAnswerActivity, snapshot: recordAnswerSnapshot,
    value, questionText: `${aq.body_md ?? ''}\n${aq.starter_code ?? ''}`,
  });

  // the assignment-level submit action can flush this question's latest
  // keystrokes before submitting it (Round 6, section B). The activity counters go out first (best effort);
  // the autosave result alone decides whether the question may be submitted.
  const flushAll = useCallback(async () => { await flushActivity(); return flush(); }, [flushActivity, flush]);
  useEffect(() => {
    registerFlush?.(flushAll);
    return () => registerFlush?.(null);
  }, [flushAll, registerFlush]);

  function change(v) { setValue(v); onChange(v); }

  const saveText = status === 'saved' && savedAt ? t.save.saved(formatTime(savedAt)) : t.save[status] ?? '';

  return (
    <section className={styles.card} aria-labelledby="answer-title">
      <div className={styles.answerHead}>
        <h3 id="answer-title" className={styles.answerTitle}>{t.yourAnswer}</h3>
        {!readOnly && (
          <span className={styles.saveState} data-state={status} role="status" aria-live="polite">{saveText}</span>
        )}
        {submitted && answer?.submitted_at && (
          <Badge tone="mint" icon={CheckCircle2}>{t.submitted(formatDateTime(answer.submitted_at))}</Badge>
        )}
      </div>

      {review?.feedback && !submitted && (
        <p className={styles.returnedBanner} role="status">{sf.returnedBanner(review.attempts + 1)}</p>
      )}
      {review?.feedback && <FeedbackCard feedback={review.feedback} />}

      <div onPasteCapture={onActivityPaste}>
        {isCode ? (
          <CodeEditor value={value} onChange={change} readOnly={readOnly} minHeight="260px"
            language={aq.programming_language || 'java'} label={t.yourAnswer} issues={readOnly ? null : issues} focus={focus} />
        ) : (
          readOnly ? (
            <AnswerView value={value} />
          ) : (
            <MarkdownField variant={isMath ? 'full' : 'compact'} autoGrow value={value} rows={isMath ? 10 : 6} maxRows={isMath ? 32 : 24}
              placeholder={t.answerPlaceholder} aria-label={t.yourAnswer} onChange={(e) => change(e.target.value)} />
          )
        )}
      </div>
      {isCode && allowRun && (aq.programming_language || 'java') === 'java' && (
        <Suspense fallback={null}><RunPanel code={value} /></Suspense>
      )}
    </section>
  );
}

// Released feedback only (RLS). Verdict as text + icon, never color alone (decision 59).
function FeedbackCard({ feedback }) {
  const Icon = VERDICTS.find((x) => x.value === feedback.verdict)?.icon;
  return (
    <div className={styles.feedbackCard} data-verdict={feedback.verdict}>
      <p className={styles.feedbackHead}>
        <strong>{sf.title}</strong>
        <span className={styles.feedbackVerdict}>
          {Icon && <Icon size={16} aria-hidden="true" />} {sf.verdict}: {verdictLabels[feedback.verdict]}
        </span>
        <span className={styles.muted}>{sf.releasedAt(formatDateTime(feedback.released_at))}</span>
      </p>
      <Markdown>{feedback.message_md}</Markdown>
    </div>
  );
}

function HintsPanel({ aq, assignment, revealed, onRevealed }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (aq.hint_count === 0) return null;
  const hintsOff = isNewModel(assignment) && assignment.hints_enabled === false;
  const staged = !isNewModel(assignment) || assignment.hints_staged !== false;
  if (hintsOff) return null;
  const shown = [...revealed].sort((a, b) => a.level - b.level);
  const next = shown.length + 1;

  async function reveal() {
    setBusy(true);
    setError('');
    const { data, error: err } = await revealHint(aq.id);
    if (err || !data?.ok) { setBusy(false); return setError(reasonText(data?.reason) ?? errors.generic); }
    const { data: list, error: e2 } = await fetchHints(aq.id);
    setBusy(false);
    if (e2) return setError(errors.generic);
    onRevealed(list);
  }

  return (
    <section className={`${styles.card} ${styles.hints}`} aria-labelledby="hints-title">
      <h3 id="hints-title" className={styles.sideTitle}><Lightbulb size={18} aria-hidden="true" />{t.hints}</h3>
      {shown.map((h) => (
        <div key={h.level} className={styles.hint}>
          <p className={styles.hintLabel}>{t.hintN(h.level)}</p>
          <Markdown>{h.content_md}</Markdown>
        </div>
      ))}
      {aq.hint_policy === 'locked' ? (
        <p className={styles.muted}><Lock size={14} aria-hidden="true" /> {t.hintsLocked}</p>
      ) : next <= aq.hint_count ? (
        <Button variant="secondary" icon={Lightbulb} loading={busy} onClick={reveal}>{staged ? t.revealHint(next, aq.hint_count) : t.revealAllHints}</Button>
      ) : (
        <p className={styles.muted}>{t.allHintsShown}</p>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section>
  );
}

function SolutionPanel({ aq, assignment, submitted, solution, onRevealed, wide = false, met = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!aq.has_solution) return null;

  async function reveal() {
    setBusy(true);
    setError('');
    const { data, error: err } = await revealSolution(aq.id);
    if (err || !data?.ok) { setBusy(false); return setError(reasonText(data?.reason) ?? errors.generic); }
    const { data: rows, error: e2 } = await fetchSolution(aq.id);
    setBusy(false);
    if (e2 || !rows?.[0]) return setError(errors.generic);
    onRevealed(rows[0]);
  }

  return (
    <section className={`${styles.card} ${styles.solution} ${wide ? styles.solutionWide : ''}`} aria-labelledby="solution-title">
      <h3 id="solution-title" className={styles.sideTitle}><Eye size={18} aria-hidden="true" />{t.solution}</h3>
      {solution ? (
        <>
          {solution.solution_code?.trim() && (
            <CodeEditor value={solution.solution_code} readOnly minHeight={wide ? '160px' : '80px'}
              language={aq.programming_language || 'java'} label={t.solution} />
          )}
          {solution.explanation_md?.trim() && (
            <div><p className={styles.hintLabel}>{t.explanation}</p><Markdown>{solution.explanation_md}</Markdown></div>
          )}
          <AssignmentSolutionImages aqId={aq.id} />
        </>
      ) : isNewModel(assignment) ? (
        assignment.solution_visibility === 'never' ? (
          <p className={styles.muted}><Lock size={14} aria-hidden="true" /> {lockedNote('never')}</p>
        ) : (
          <RevealButton note={lockedNote(assignment.solution_visibility, met)} loading={busy} onClick={reveal}>{t.revealSolution}</RevealButton>
        )
      ) : aq.solution_policy === 'locked' ? (
        <p className={styles.muted}><Lock size={14} aria-hidden="true" /> {t.solutionLocked}</p>
      ) : submitted ? (
        <Button variant="secondary" icon={Eye} loading={busy} onClick={reveal}>{t.revealSolution}</Button>
      ) : (
        <p className={styles.muted}><Lock size={14} aria-hidden="true" /> {t.solutionAfterSubmit}</p>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section>
  );
}

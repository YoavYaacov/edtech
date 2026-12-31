import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import BackLink from '../../components/ui/BackLink';
import { Check, ChevronDown, Copy, Lightbulb, LightbulbOff, CircleMinus, Lock, LockOpen, Plus, RotateCcw, Send, Trash2, XCircle } from 'lucide-react';
import { DragHandle, arrayMove, useDragSort, usePendingOrder } from '../../components/ui/DragSort';
import PageHeader from '../../components/ui/PageHeader';
import Button from '../../components/ui/Button';
import IconButton from '../../components/ui/IconButton';
import Badge from '../../components/ui/Badge';
import TextField from '../../components/ui/TextField';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import UndoBar from '../../components/ui/UndoBar';
import { ErrorState, LoadingState } from '../../components/ui/States';
import MarkdownField from '../../components/markdown/MarkdownField';
import Markdown from '../../components/markdown/Markdown';
import ActionMenu from '../../components/ui/ActionMenu';
import ProgressPanel from './ProgressPanel';
import QuestionPicker from './QuestionPicker';
import CloneAssignmentDialog from './CloneAssignmentDialog';
import { showToast } from '../../components/ui/Toast';
import { assignmentLanguage as alt, cloneAssignment as cloneT } from '../../i18n/he';
import { codeRun as cr, newAssignment as newAssignmentText } from '../../i18n/he';
import { showsProgrammingLanguage } from '../content/courseKind';
import { statusTone } from './AssignmentsPage';
import {
  addAssignmentQuestion, addRecipient, assignClass, deleteAssignment, fetchAssignmentClasses, unassignClass, fetchAssignment, fetchAssignmentQuestions, fetchRecipients,
  fetchAssignmentLanguageStatus, publishAssignment, removeAssignmentQuestion, removeRecipient, reorderAssignmentQuestions, restoreAssignmentQuestion, setAssignmentClosed,
  unpublishAssignment, updateAssignment, updateAssignmentQuestion,
} from './assignmentsApi';
import { courseLanguageList, fetchEnrollments } from '../content/contentApi';
import { fetchClassesOf } from '../lessons/lessonsApi';
import { unitHue } from '../../lib/topicColors';
import { useTooltip } from '../../components/ui/Tooltip';
import { BlockersPanel, LanguagePanel } from './LanguagePanels';
import { useAsync } from '../../lib/useAsync';
import { partLetter, partName, structureQuestions, unitLabel } from '../../lib/questionParts';
import { assignmentLabels as AL, assignments as t, common, errors, languages as langNames, nav } from '../../i18n/he';
import styles from './assignments.module.css';
import Notice from '../../components/ui/Notice';

const pad = (n) => String(n).padStart(2, '0');
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (s) => (s ? new Date(s).toISOString() : null);

export default function AssignmentPage() {
  const { assignmentId } = useParams();
  const navigate = useNavigate();
  const navState = useLocation().state;
  const recipientsFailed = navState?.recipientsFailed === true;
  const aQ = useAsync(() => fetchAssignment(assignmentId), [assignmentId]);
  const qQ = useAsync(() => fetchAssignmentQuestions(assignmentId), [assignmentId]);
  const rQ = useAsync(() => fetchRecipients(assignmentId), [assignmentId]);
  const courseId = aQ.data?.course_id;
  const eQ = useAsync(() => (courseId ? fetchEnrollments(courseId) : Promise.resolve({ data: [], error: null })), [courseId]);
  const kQ = useAsync(() => (courseId ? fetchClassesOf(courseId) : Promise.resolve({ data: [], error: null })), [courseId]);
  const acQ = useAsync(() => fetchAssignmentClasses(assignmentId), [assignmentId]);
  const [action, setAction] = useState(null); // publish | unpublish | close | delete
  // Draft in a multi-language course: what blocks publishing in the assignment's language (server-computed).
  const draftLang = aQ.data?.status === 'draft' && courseLanguageList(aQ.data?.course).length > 1;
  const langQ = useAsync(
    () => (draftLang ? fetchAssignmentLanguageStatus(assignmentId) : Promise.resolve({ data: null, error: null })),
    [assignmentId, draftLang, aQ.data?.programming_language, qQ.data, rQ.data]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ kind: '', text: '' });
  // An action that FAILED keeps its dialog open and explains why, inside the dialog (where the teacher is looking).
  const [dialogError, setDialogError] = useState(null); // { text, items?, language? }
  const [cloning, setCloning] = useState(false);
  const inflight = useRef(false);

  if (aQ.status === 'loading') return <LoadingState />;
  if (aQ.status === 'error') return <ErrorState message={errors.generic} onRetry={aQ.reload} />;
  if (!aQ.data) return <ErrorState message={t.notFound}><Link to="/teacher/assignments">{nav.assignments}</Link></ErrorState>;

  const a = aQ.data;
  const isDraft = a.status === 'draft';
  const reloadAll = () => { aQ.reload(); qQ.reload(); rQ.reload(); };

  // Turns a failed call into the message shown in the dialog. Never throws.
  function describeFailure(res, thrown) {
    const E = t.actionErrors;
    if (thrown) return { text: E.network };
    if (res.error) {
      const msg = String(res.error.message ?? '');
      if (/failed to fetch|network|fetch failed|load failed/i.test(msg)) return { text: E.network };
      return { text: E.server };
    }
    const d = res.data;
    if (d?.reason === 'variants_missing') {
      const items = Array.isArray(d.items) ? d.items : [];
      const lang = langNames[a.programming_language] ?? a.programming_language ?? '';
      return items.length
        ? { text: E.variants_missing(lang, items.length), items, language: a.programming_language }
        : { text: E.variants_missing_generic(lang) };
    }
    return { text: E[d?.reason] ?? t.reasons[d?.reason] ?? E.generic };
  }

  async function runAction(kind = action) {
    if (inflight.current) return; // double-click / duplicate submit guard: one request at a time
    inflight.current = true;
    setBusy(true);
    setMessage({ kind: '', text: '' });
    setDialogError(null);
    let res = null;
    let thrown = false;
    try {
      if (kind === 'publish') res = await publishAssignment(a.id);
      else if (kind === 'unpublish') res = await unpublishAssignment(a.id);
      else if (kind === 'close') res = await setAssignmentClosed(a.id, true);
      else if (kind === 'reopen') res = await setAssignmentClosed(a.id, false);
      else if (kind === 'delete') res = await deleteAssignment(a.id);
    } catch { thrown = true; }
    inflight.current = false;
    setBusy(false);

    // success is decided ONLY by the server's answer
    const okDelete = kind === 'delete' && !thrown && !res?.error && res?.data?.length > 0;
    const okRpc = kind !== 'delete' && !thrown && res && !res.error && res.data?.ok === true;
    if (!okDelete && !okRpc) {
      const failure = kind === 'delete' && !thrown && !res?.error ? { text: errors.generic } : describeFailure(res, thrown);
      if (res?.data?.reason === 'variants_missing') langQ.reload();
      if (kind === 'reopen') return setMessage({ kind: 'error', text: failure.text }); // no dialog for reopen
      return setDialogError(failure); // dialog stays open, no success-looking UI
    }
    setAction(null);
    if (kind === 'delete') return navigate('/teacher/assignments', { replace: true });
    if (kind === 'publish') showToast(t.published);
    reloadAll();
    langQ.reload();
  }

  const dialogs = {
    publish: { title: t.publishTitle, body: t.publishBody, label: t.publish },
    unpublish: { title: t.unpublishTitle, body: t.unpublishBody, label: t.unpublish },
    close: { title: t.closeTitle, body: t.closeBody, label: t.close },
    delete: { title: t.deleteTitle, body: t.deleteBody, label: t.deleteDraft, danger: true },
  };

  const students = (rQ.data ?? []).map((r) => r.student).filter(Boolean);

  return (
    <>
      <BackLink to="/teacher/assignments" className={styles.backLink}>{nav.assignments}</BackLink>
      <PageHeader title={a.title} subtitle={a.course?.title} />
      {recipientsFailed && <Notice tone="error">{navState.languageMismatch ? newAssignmentText.recipientsLanguage : newAssignmentText.recipientsFailed}</Notice>}
      {/* Round 6, section H: "פרסום מטלה" moves to the bottom of the form (after
          details/questions/students, right before this same status area's own
          confirm dialog) — the teacher fills the form top-to-bottom and
          publishes only once done, not at the very top before anything is
          filled in. The status badge and the other lifecycle actions
          (delete/unpublish/close/reopen), which act on an assignment that
          already exists rather than finish building a new one, stay here. */}
      <div className={styles.statusBar}>
        <Badge tone={statusTone[a.status]}>{AL.status[a.status]}</Badge>
        {courseLanguageList(a.course).length > 1 && a.programming_language && <Badge tone="sky">{langNames[a.programming_language] ?? a.programming_language}</Badge>}
        <div className={styles.actionsRow}>
          {a.programming_language && courseLanguageList(a.course).filter((l) => l !== a.programming_language).length > 0 && (
            <IconButton variant="secondary" icon={Copy} label={cloneT.button} onClick={() => setCloning(true)} />
          )}
          {isDraft && <IconButton variant="danger" icon={Trash2} label={t.deleteDraft} onClick={() => { setDialogError(null); setAction('delete'); }} />}
          {a.status === 'published' && <Button variant="ghost" icon={RotateCcw} title={t.lifecycleHelp.unpublish}
            onClick={() => { setDialogError(null); setAction('unpublish'); }}>{t.unpublish}</Button>}
          {a.status === 'published' && <Button variant="secondary" icon={XCircle} title={t.lifecycleHelp.close}
            onClick={() => { setDialogError(null); setAction('close'); }}>{t.close}</Button>}
          {a.status === 'closed' && <Button variant="secondary" icon={RotateCcw} loading={busy} title={t.lifecycleHelp.reopen}
            onClick={() => runAction('reopen')}>{t.reopen}</Button>}
        </div>
      </div>
      {/* The lifecycle explanations live in each button's tooltip and in the confirm dialog (Yoav 14.12: no needless text blocks). */}
      {message.text && <Notice tone={message.kind === 'error' ? 'error' : 'success'} autoHideMs={6000}>{message.text}</Notice>}

      {/* Batch 18: once the assignment is out, what the teacher comes back for is
          how the students are doing — so progress comes first, above the form,
          instead of below the details, questions and the whole roster. */}
      {!isDraft && qQ.status === 'ready' && rQ.status === 'ready' && (
        <ProgressPanel questions={structureQuestions(qQ.data).units.map((x) => ({ ...x, title: x.title ?? x.question?.title, label: unitLabel(x) }))}
          students={students} assignmentId={a.id} assignment={a}
          submittedAt={Object.fromEntries((rQ.data ?? []).map((r) => [r.student_id, r.submitted_at ?? null]))}
          recipientInfo={Object.fromEntries((rQ.data ?? []).map((r) => [r.student_id, { reopenedAt: r.reopened_at ?? null, submittedBy: r.submitted_by ?? null }]))}
          onReopened={rQ.reload} />
      )}

      <DetailsPanel assignment={a} onSaved={aQ.reload}
        canRun={typeof a.allow_code_run === 'boolean' && showsProgrammingLanguage(a.course, { hasCodeQuestions: false }) && (a.programming_language ?? a.course?.programming_language ?? 'java') === 'java'} />

      {isDraft && courseLanguageList(a.course).length > 1 && (
        <LanguagePanel assignment={a} languages={courseLanguageList(a.course)} onChanged={() => { aQ.reload(); rQ.reload(); }} />
      )}

      {/* Gate on qQ.data, not qQ.status === 'ready': useAsync's reload() flips status to
          'loading' immediately but keeps the previous data (see useAsync.js) — gating on
          status here used to unmount QuestionsPanel on every add/remove (onChanged calls
          qQ.reload()), which destroyed its search text, filters and scroll position for no
          reason. Gating on data keeps it mounted across a reload; the panel only disappears
          before the very first load, exactly as before. */}
      {qQ.data && (
        <QuestionsPanel assignment={a} items={structureQuestions(qQ.data).questions} onChanged={qQ.reload} />
      )}
      {qQ.status === 'error' && <ErrorState message={errors.generic} onRetry={qQ.reload} />}

      {isDraft && langQ.data && <BlockersPanel status={langQ.data} />}

      {rQ.status === 'ready' && eQ.status === 'ready' && (
        <StudentsPanel assignment={a} recipients={rQ.data} enrolled={eQ.data} defaultOpen={isDraft}
          classes={(kQ.data ?? []).filter((c) => (c.kind ?? 'class') === 'class')} linkedClassIds={(acQ.data ?? []).map((r) => r.class_id)}
          onChanged={() => { rQ.reload(); acQ.reload(); }} />
      )}

      {isDraft && (
        <div className={styles.panel}>
          <p className={styles.muted}>{t.lifecycleHelp.draft}</p>
          <div className={styles.actionsRow}>
            <Button icon={Send} onClick={() => { setDialogError(null); setAction('publish'); }}>{t.publish}</Button>
          </div>
        </div>
      )}

      {action && (
        <ConfirmDialog open title={dialogs[action].title} body={dialogs[action].body} danger={dialogs[action].danger}
          confirmLabel={dialogs[action].label} busy={busy} onConfirm={() => runAction(action)}
          onCancel={() => { if (!busy) { setAction(null); setDialogError(null); } }}>
          {dialogError && (
            <div className={`${styles.errorNote} ${styles.dialogError}`} role="alert">
              <p>{dialogError.text}</p>
              {dialogError.items && (
                <ul>
                  {dialogError.items.map((i) => (
                    <li key={i.question_id}>
                      <strong>{i.title}</strong>
                      {i.kind === 'missing_variant' && <> <Link to={`/teacher/questions/${i.question_id}?variant=${dialogError.language}`}>{alt.createManual}</Link></>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </ConfirmDialog>
      )}
      {cloning && <CloneAssignmentDialog assignment={a} languages={courseLanguageList(a.course)} onClose={() => setCloning(false)} />}
    </>
  );
}

function DetailsPanel({ assignment, onSaved, canRun = false }) {
  const [v, setV] = useState({ title: assignment.title, due: toLocalInput(assignment.due_at), instructions: assignment.instructions_md, run: assignment.allow_code_run === true });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ kind: '', text: '' });
  const runChanged = canRun && v.run !== (assignment.allow_code_run === true);
  const dirty = v.title !== assignment.title || v.due !== toLocalInput(assignment.due_at) || v.instructions !== assignment.instructions_md || runChanged;

  async function save(e) {
    e.preventDefault();
    if (!v.title.trim()) return setNote({ kind: 'error', text: t.titleRequired });
    setBusy(true);
    const { error } = await updateAssignment(assignment.id, {
      title: v.title.trim(), due_at: fromLocalInput(v.due), instructions_md: v.instructions,
      ...(runChanged ? { allow_code_run: v.run } : {}),
    });
    setBusy(false);
    if (error) return setNote({ kind: 'error', text: errors.generic });
    setNote({ kind: 'success', text: t.detailsSaved });
    onSaved();
  }

  return (
    <form className={styles.panel} onSubmit={save} noValidate aria-labelledby="details-title">
      <h2 id="details-title" className={styles.panelTitle}>{t.details}</h2>
      <div className={styles.createGrid}>
        <TextField label={t.titleLabel} value={v.title} maxLength={200} onChange={(e) => setV({ ...v, title: e.target.value })} />
        <TextField label={t.dueLabel} type="datetime-local" value={v.due} dir="ltr" onChange={(e) => setV({ ...v, due: e.target.value })} />
      </div>
      <MarkdownField previewFirst variant="compact" autoGrow maxRows={16} label={t.instructions} rows={2} value={v.instructions} onChange={(e) => setV({ ...v, instructions: e.target.value })} />
      {canRun && (
        <label className={styles.runCheck} title={cr.allowNote}>
          <input type="checkbox" checked={v.run} onChange={(e) => setV({ ...v, run: e.target.checked })} />{cr.allow}
        </label>
      )}
      {note.text && <Notice tone={note.kind === 'error' ? 'error' : 'success'} autoHideMs={6000}>{note.text}</Notice>}
      <div className={styles.actionsRow}>
        <Button type="submit" variant="secondary" loading={busy} disabled={!dirty}>{t.saveDetails}</Button>
      </div>
    </form>
  );
}

function QuestionsPanel({ assignment, items, onChanged }) {
  const isDraft = assignment.status === 'draft';
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const usedIds = items.map((x) => x.question_id);
  // Removed questions that can still be brought back (Yoav 31.12: one was removed by mistake). The removal is saved at
  // once, so leaving the page never loses or half-saves anything; "undo" puts each one back where it was, with the same
  // hint and solution settings, for 20 seconds. A second removal in that time joins the first and restarts the clock.
  const [removed, setRemoved] = useState([]); // [{ aqId, questionId, index, hintPolicy, solutionPolicy }]
  const [undoBusy, setUndoBusy] = useState(false);

  async function run(fn) {
    setBusy(true);
    setError('');
    const { error: err } = await fn();
    setBusy(false);
    if (err) return setError(errors.generic);
    return onChanged();
  }

  const pending = usePendingOrder();
  const sort = useDragSort((_, from, to) => {
    const ids = arrayMove(items.map((x) => x.id), from, to);
    pending.hold('', ids, run(() => reorderAssignmentQuestions(ids, new Map(items.map((x) => [x.id, x.position])))));
  }, { disabled: busy });
  const shown = pending.apply('', items, (x) => x.id);
  const nextPos = items.reduce((m, x) => Math.max(m, x.position), 0) + 1;

  async function remove(x, index) {
    setBusy(true);
    setError('');
    const { error: err } = await removeAssignmentQuestion(x.id);
    setBusy(false);
    if (err) return setError(errors.generic);
    setRemoved((r) => [...r, { aqId: x.id, questionId: x.question_id, index, hintPolicy: x.hint_policy, solutionPolicy: x.solution_policy }]);
    return onChanged();
  }

  async function undo() {
    if (undoBusy || removed.length === 0) return;
    setUndoBusy(true);
    setError('');
    const gone = new Set(removed.map((r) => r.aqId));
    const left = items.filter((x) => !gone.has(x.id));          // the list may not have reloaded yet
    const ids = left.map((x) => x.id);
    const positions = new Map(left.map((x) => [x.id, x.position]));
    const already = new Set(left.map((x) => x.question_id));     // added again from the bank meanwhile: nothing to bring back
    let failed = false;
    // last removed first: each goes back to the place it had at the moment it was removed, so the order is exactly as before
    for (const r of [...removed].reverse()) {
      if (already.has(r.questionId)) continue;
      const at = Math.min(r.index, ids.length);
      // eslint-disable-next-line no-await-in-loop
      const { data, error: err } = await restoreAssignmentQuestion(assignment.id, { questionId: r.questionId, position: at + 1, hintPolicy: r.hintPolicy, solutionPolicy: r.solutionPolicy });
      if (err || !data?.id) { failed = true; continue; }
      ids.splice(at, 0, data.id);
      positions.set(data.id, at + 1);
    }
    const { error: orderErr } = await reorderAssignmentQuestions(ids, positions);
    setRemoved([]);
    setUndoBusy(false);
    if (failed || orderErr) setError(failed ? t.restoreFailed : errors.generic);
    onChanged();
  }

  return (
    <section className={styles.panel} aria-labelledby="questions-title">
      <h2 id="questions-title" className={styles.panelTitle}>{t.questions}</h2>
      <p className={styles.muted}>{isDraft ? t.questionsDraftNote : <><Lock size={14} aria-hidden="true" /> {t.questionsFrozenNote}</>}</p>
      {error && <p className={styles.errorNote} role="alert">{error}</p>}
      {items.length === 0 && <p className={styles.muted}>{t.noQuestions}</p>}
      <ol className={styles.qList}>
        {shown.map((x, i) => {
          const title = isDraft ? x.question?.title : x.title;
          const parts = x.parts ?? [];
          const hintCount = isDraft ? x.question?.question_hints?.[0]?.count ?? 0
            : parts.length ? parts.reduce((n, p) => n + (p.hint_count ?? 0), 0) : x.hint_count;
          // a published question with parts: its policies were copied to every part, so a change goes to all of them
          const setPolicy = (patch) => run(async () => {
            for (const id of [x.id, ...parts.map((p) => p.id)]) {
              const r = await updateAssignmentQuestion(id, patch);
              if (r.error) return r;
            }
            return { error: null };
          });
          const bankChanged = !isDraft && x.question && x.snapshot_at && new Date(x.question.updated_at) > new Date(x.snapshot_at);
          return (
            <li key={x.id} className={styles.qItem} {...sort.item('', i)}>
              <div className={styles.qTop}>
                {isDraft && shown.length > 1 && <DragHandle sort={sort} index={i} count={shown.length} label={title} disabled={busy} />}
                <span className={styles.qNum}>{i + 1}</span>
                {/* the title and its labels stay together; the remove action sits apart at the row's end, behind a thin
                    divider, so it can't be read as closing the "draft in the bank" label next to it (Yoav 31.12) */}
                <span className={styles.qHead}>
                  <span className={styles.qTitle}>{title}</span>
                  {parts.length > 0 && <Badge tone="lavender">{t.partsCount(parts.length)}</Badge>}
                  {isDraft && x.question?.status === 'draft' && <Badge tone="butter">{t.bankDraftWarning}</Badge>}
                </span>
                {isDraft && (
                  <span className={styles.qActions}>
                    <RemoveQuestionButton title={title} disabled={busy || undoBusy} onClick={() => remove(x, i)} />
                  </span>
                )}
              </div>
              {bankChanged && <p className={styles.note}>{t.bankChanged}</p>}
              <QuestionBody stem={isDraft ? x.question?.body_md : x.body_md} title={title}
                parts={isDraft ? [...(x.question?.question_parts ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((p, j) => ({ key: j, name: (p.label ?? '').trim() || partLetter(j), body_md: p.body_md }))
                  : parts.map((p, j) => ({ key: p.id, name: partName(p, j), body_md: p.body_md }))}>
                <PolicyChip kind="hint" off={hintCount === 0 || x.hint_policy === 'locked'} count={hintCount}
                  label={hintCount === 0 ? `${t.hints}: ${t.hintsCount(0)}` : `${t.hints} (${t.hintsCount(hintCount)}): ${AL.hintPolicy[x.hint_policy] ?? ''}`}
                  heading={`${t.hints} (${t.hintsCount(hintCount)})`} disabled={busy || hintCount === 0}
                  items={Object.entries(AL.hintPolicy).map(([v, l]) => ({ label: l, checked: x.hint_policy === v,
                    onSelect: () => { if (x.hint_policy !== v) setPolicy({ hint_policy: v }); } }))} />
                <PolicyChip kind="solution" off={x.solution_policy === 'locked'}
                  label={`${t.solution}: ${AL.solutionPolicy[x.solution_policy] ?? ''}`} heading={t.solution} disabled={busy}
                  items={Object.entries(AL.solutionPolicy).map(([v, l]) => ({ label: l, checked: x.solution_policy === v,
                    onSelect: () => { if (x.solution_policy !== v) setPolicy({ solution_policy: v }); } }))} />
              </QuestionBody>
            </li>
          );
        })}
      </ol>

      {isDraft && !picking && <Button variant="secondary" icon={Plus} onClick={() => setPicking(true)}>{t.addQuestions}</Button>}
      {isDraft && picking && (
        <QuestionPicker courseId={assignment.course_id} usedIds={usedIds} nextPos={nextPos}
          onAdd={(qid, pos) => addAssignmentQuestion(assignment.id, qid, pos)}
          onClose={(added) => { setPicking(false); if (added) onChanged(); }} />
      )}
      <UndoBar open={removed.length > 0} restartKey={removed.length} seconds={20} busy={undoBusy}
        message={removed.length === 1 ? t.removedOne : t.removedMany(removed.length)}
        onUndo={undo} onExpire={() => setRemoved([])} />
    </section>
  );
}

// "Remove from the assignment": a minus-in-a-circle icon (not a bare X, and not lines that look like the drag handle, which read as closing the label beside it), with the
// tooltip saying exactly what it does. Quiet until hovered; the hover is a clear pastel, not red alone (Yoav 29.12).
function RemoveQuestionButton({ title, disabled, onClick }) {
  const tip = useTooltip(t.remove, { disabled, rest: { onClick } });
  return (
    <button type="button" className={`${styles.iconBtn} ${styles.removeQ}`} disabled={disabled} aria-label={`${t.remove}: ${title}`} {...tip.triggerProps}>
      <CircleMinus size={18} aria-hidden="true" />
      {tip.node}
    </button>
  );
}

// The question text under its title (rendered Markdown + math, as in the question picker): the start of it, with a quiet
// "show more / less" only when it is longer than the clamp. `children` (the hint and solution controls) sit on the same row.
function QuestionBody({ stem, parts, title, children }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const box = useRef(null);
  const id = useId();
  const hasText = Boolean((stem ?? '').trim()) || parts.some((p) => (p.body_md ?? '').trim());
  useLayoutEffect(() => {
    const el = box.current; if (!el) return undefined;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 2);
    check();
    if (typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(check); ro.observe(el);
    return () => ro.disconnect();
  }, [stem, parts.length]);
  return (
    <>
      {hasText && (
        <div ref={box} id={id} className={styles.qBody} data-expanded={open || undefined} data-long={long || undefined}>
          {(stem ?? '').trim() && <Markdown>{stem}</Markdown>}
          {parts.map((p) => (
            <div key={p.key} className={styles.qPart}>
              <span className={styles.qPartName}>{t.partN(p.name)}</span>
              <Markdown>{p.body_md ?? ''}</Markdown>
            </div>
          ))}
        </div>
      )}
      <div className={styles.qFoot}>
        {hasText && (long || open) && (
          <button type="button" className={styles.qMore} aria-expanded={open} aria-controls={id}
            aria-label={`${open ? t.showLess : t.showMore}: ${title ?? ''}`} onClick={() => setOpen((o) => !o)}>
            {open ? t.showLess : t.showMore}<ChevronDown size={15} aria-hidden="true" className={styles.qMoreCaret} />
          </button>
        )}
        <span className={styles.qControls}>{children}</span>
      </div>
    </>
  );
}

// A small pastel control (icon + little arrow) that opens the policy list. The icon shows the state at a glance:
// a light bulb for hints (off when locked or none), an open lock for a solution that opens after submission (closed when locked).
const POLICY_ICONS = { hint: [Lightbulb, LightbulbOff], solution: [LockOpen, Lock] };
function PolicyChip({ kind, off, count, label, heading, items, disabled }) {
  const Icon = POLICY_ICONS[kind][off ? 1 : 0];
  return (
    <ActionMenu label={label} heading={heading} items={items}
      trigger={(props) => <PolicyChipButton {...props} kind={kind} off={off} count={count} label={label} disabled={disabled} icon={Icon} />} />
  );
}
function PolicyChipButton({ icon: Icon, kind, off, count, label, disabled, onClick, ...aria }) {
  const tip = useTooltip(label, { disabled, rest: { onClick } });
  return (
    <button type="button" className={styles.policyChip} data-kind={kind} data-off={off || undefined} aria-label={label} disabled={disabled}
      {...aria} {...tip.triggerProps}>
      <Icon size={16} aria-hidden="true" />
      {count > 0 && <span className={styles.policyCount} aria-hidden="true">{count}</span>}
      <ChevronDown size={13} aria-hidden="true" className={styles.policyCaret} />
      {tip.node}
    </button>
  );
}

// One class as a pastel chip: pressed = the assignment goes to the class, also to students who join it later (M16).
function ClassChip({ cls, hue, on, disabled, tip, onToggle }) {
  const main = useTooltip(tip, { rest: { onClick: onToggle } });
  return (
    <span className={styles.classChipWrap} style={{ '--h': hue }}>
      <button type="button" className={styles.classChip} aria-pressed={on} disabled={disabled} aria-label={`${cls.title}: ${tip}`} {...main.triggerProps}>
        {on && <Check size={15} aria-hidden="true" />}{cls.title}
      </button>
      {main.node}
    </span>
  );
}

function StudentsPanel({ assignment, recipients, enrolled, classes = [], linkedClassIds = [], onChanged, defaultOpen = true }) {
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const chosen = new Set(recipients.map((r) => r.student_id));
  const lang = assignment.programming_language;
  const mismatch = (e) => Boolean(lang) && (e.programming_language ?? null) !== lang && !chosen.has(e.student_id);
  const viaClass = new Set(classes.filter((c) => linkedClassIds.includes(c.id)).flatMap((c) => (c.members ?? []).map((m) => m.student_id)));
  // with classes, single students are a secondary choice: folded, open when some were picked one by one
  const singles = [...chosen].filter((id) => !viaClass.has(id)).length;
  const [singlesOpen, setSinglesOpen] = useState(null);   // null = follow the data (it may still be loading)
  const showSingles = singlesOpen ?? singles > 0;

  const isDraft = assignment.status === 'draft';
  const canEdit = assignment.status !== 'closed';
  const membersOf = (c) => (c.members ?? []).map((m) => m.student_id);
  async function toggleClass(c) {
    if (busyId) return;
    setBusyId(c.id);
    setError('');
    if (linkedClassIds.includes(c.id)) {
      if (!isDraft) { setBusyId(null); return; }   // once published a class stays; single students can still be removed below
      const keep = classes.filter((k) => k.id !== c.id && linkedClassIds.includes(k.id)).flatMap(membersOf);
      const { error: err } = await unassignClass(assignment.id, c.id, membersOf(c), keep);
      if (err) setError(errors.generic);
    } else {
      const { data, error: err } = await assignClass(assignment.id, c.id);
      if (err) setError(errors.generic);
      else if (data?.ok === false) setError(t.classErrors[data.reason] ?? errors.generic);
    }
    setBusyId(null);
    onChanged();
  }

  async function toggle(studentId) {
    setBusyId(studentId);
    setError('');
    if (chosen.has(studentId)) {
      const { data, error: err } = await removeRecipient(assignment.id, studentId);
      if (err) setError(errors.generic);
      else if (!data?.length) setError(t.cannotRemove);
    } else {
      const { error: err } = await addRecipient(assignment.id, studentId);
      if (err) setError(errors.generic);
    }
    setBusyId(null);
    onChanged();
  }

  return (
    // Batch 18: a collapsible section. Open while drafting (the teacher is choosing
    // recipients); collapsed once published, so a class-sized roster no longer
    // pushes everything below it out of view. The summary keeps the count visible.
    <details className={`${styles.panel} ${styles.collapsible}`} open={defaultOpen || undefined} aria-labelledby="students-title">
      <summary className={styles.collapsibleSummary}>
        <h2 id="students-title" className={styles.panelTitle}>{t.students}</h2>
        <span className={styles.collapsibleCount}>{t.studentsChosen(chosen.size, enrolled.length)}</span>
        <ChevronDown size={18} aria-hidden="true" className={styles.collapsibleChevron} />
      </summary>
      <div className={styles.collapsibleBody}>
      <p className={styles.muted}>{classes.length ? t.studentsExplain2 : t.studentsExplain}</p>
      {classes.length > 0 && (
        <div className={styles.classRow} role="group" aria-label={t.classesLabel}>
          {classes.map((c, i) => {
            const on = linkedClassIds.includes(c.id);
            const tip = on ? (isDraft ? t.classTipOn : t.classTipLocked) : t.classTipAdd(membersOf(c).length);
            return (
              <ClassChip key={c.id} cls={c} hue={unitHue(i)} on={on} tip={tip}
                disabled={!canEdit || busyId === c.id || (on && !isDraft)} onToggle={() => toggleClass(c)} />
            );
          })}
        </div>
      )}
      {enrolled.length === 0 && <p className={styles.muted}>{t.noEnrolled}</p>}
      {classes.length > 0 && enrolled.length > 0 && (
        <button type="button" className={styles.singlesToggle} aria-expanded={showSingles} onClick={() => setSinglesOpen(!showSingles)}>
          <ChevronDown size={16} aria-hidden="true" />{t.singles(singles)}
        </button>
      )}
      {(classes.length === 0 || showSingles) && <ul className={styles.studentList}>
        {enrolled.map((e) => (
          <li key={e.student_id}>
            <label className={`${styles.studentOption} ${chosen.has(e.student_id) ? styles.studentOn : ''}`}>
              <input type="checkbox" checked={chosen.has(e.student_id)} disabled={busyId === e.student_id || mismatch(e) || (viaClass.has(e.student_id) && chosen.has(e.student_id))}
                onChange={() => toggle(e.student_id)} />
              <span>{e.student?.full_name}</span>
              {viaClass.has(e.student_id) && chosen.has(e.student_id) && <span className={styles.recipientLang}>{t.viaClass}</span>}
              {mismatch(e) && <span className={styles.recipientLang}>{e.programming_language ? alt.recipientMismatch(langNames[e.programming_language] ?? e.programming_language) : alt.recipientNoLanguage}</span>}
            </label>
          </li>
        ))}
      </ul>}
      {error && <p className={styles.errorNote} role="alert">{error}</p>}
      </div>
    </details>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import BackLink from '../../components/ui/BackLink';
import { ArrowDown, ArrowUp, Copy, Lock, Plus, RotateCcw, Send, Trash2, X, XCircle } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Select from '../../components/ui/Select';
import TextField from '../../components/ui/TextField';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { ErrorState, LoadingState } from '../../components/ui/States';
import MarkdownField from '../../components/markdown/MarkdownField';
import ProgressPanel from './ProgressPanel';
import CloneAssignmentDialog from './CloneAssignmentDialog';
import { showToast } from '../../components/ui/Toast';
import { assignmentLanguage as alt, cloneAssignment as cloneT } from '../../i18n/he';
import { statusTone } from './AssignmentsPage';
import {
  addAssignmentQuestion, addRecipient, deleteAssignment, fetchAssignment, fetchAssignmentQuestions, fetchRecipients,
  fetchAssignmentLanguageStatus, publishAssignment, removeAssignmentQuestion, removeRecipient, reorderAssignmentQuestions, setAssignmentClosed,
  unpublishAssignment, updateAssignment, updateAssignmentQuestion,
} from './assignmentsApi';
import { courseLanguageList, fetchEnrollments, fetchTopics } from '../content/contentApi';
import { BlockersPanel, LanguagePanel } from './LanguagePanels';
import { buildTree, descendantIds, flattenTree } from '../../lib/topicTree';
import { fetchQuestions } from '../questions/questionsApi';
import { useAsync } from '../../lib/useAsync';
import { assignmentLabels as AL, assignments as t, common, errors, languages as langNames, nav, questionLabels as QL, questions as qt } from '../../i18n/he';
import styles from './assignments.module.css';
import Notice from '../../components/ui/Notice';

const pad = (n) => String(n).padStart(2, '0');
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (s) => (s ? new Date(s).toISOString() : null);
const toOptions = (obj) => Object.entries(obj).map(([value, label]) => ({ value, label }));

export default function AssignmentPage() {
  const { assignmentId } = useParams();
  const navigate = useNavigate();
  const aQ = useAsync(() => fetchAssignment(assignmentId), [assignmentId]);
  const qQ = useAsync(() => fetchAssignmentQuestions(assignmentId), [assignmentId]);
  const rQ = useAsync(() => fetchRecipients(assignmentId), [assignmentId]);
  const courseId = aQ.data?.course_id;
  const eQ = useAsync(() => (courseId ? fetchEnrollments(courseId) : Promise.resolve({ data: [], error: null })), [courseId]);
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
            <Button variant="secondary" icon={Copy} onClick={() => setCloning(true)}>{cloneT.button}</Button>
          )}
          {isDraft && <Button variant="dangerGhost" icon={Trash2} onClick={() => { setDialogError(null); setAction('delete'); }}>{t.deleteDraft}</Button>}
          {a.status === 'published' && <Button variant="ghost" icon={RotateCcw} title={t.lifecycleHelp.unpublish}
            onClick={() => { setDialogError(null); setAction('unpublish'); }}>{t.unpublish}</Button>}
          {a.status === 'published' && <Button variant="secondary" icon={XCircle} title={t.lifecycleHelp.close}
            onClick={() => { setDialogError(null); setAction('close'); }}>{t.close}</Button>}
          {a.status === 'closed' && <Button variant="secondary" icon={RotateCcw} loading={busy} title={t.lifecycleHelp.reopen}
            onClick={() => runAction('reopen')}>{t.reopen}</Button>}
        </div>
      </div>
      <ul className={styles.lifecycleHelp}>
        {a.status === 'published' && <li>{t.lifecycleHelp.close}</li>}
        {a.status === 'published' && <li>{t.lifecycleHelp.unpublish}</li>}
        {a.status === 'closed' && <li>{t.lifecycleHelp.reopen}</li>}
      </ul>
      {message.text && <Notice tone={message.kind === 'error' ? 'error' : 'success'} autoHideMs={6000}>{message.text}</Notice>}

      <DetailsPanel assignment={a} onSaved={aQ.reload} />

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
        <QuestionsPanel assignment={a} items={qQ.data} onChanged={qQ.reload} />
      )}
      {qQ.status === 'error' && <ErrorState message={errors.generic} onRetry={qQ.reload} />}

      {isDraft && langQ.data && <BlockersPanel status={langQ.data} />}

      {rQ.status === 'ready' && eQ.status === 'ready' && (
        <StudentsPanel assignment={a} recipients={rQ.data} enrolled={eQ.data} onChanged={rQ.reload} />
      )}

      {!isDraft && qQ.status === 'ready' && rQ.status === 'ready' && (
        <ProgressPanel questions={qQ.data.map((x) => ({ ...x, title: x.title ?? x.question?.title }))} students={students} assignmentId={a.id} />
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

function DetailsPanel({ assignment, onSaved }) {
  const [v, setV] = useState({ title: assignment.title, due: toLocalInput(assignment.due_at), instructions: assignment.instructions_md });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ kind: '', text: '' });
  const dirty = v.title !== assignment.title || v.due !== toLocalInput(assignment.due_at) || v.instructions !== assignment.instructions_md;

  async function save(e) {
    e.preventDefault();
    if (!v.title.trim()) return setNote({ kind: 'error', text: t.titleRequired });
    setBusy(true);
    const { error } = await updateAssignment(assignment.id, {
      title: v.title.trim(), due_at: fromLocalInput(v.due), instructions_md: v.instructions,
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
      <MarkdownField label={t.instructions} rows={3} value={v.instructions} onChange={(e) => setV({ ...v, instructions: e.target.value })} />
      {note.text && <Notice tone={note.kind === 'error' ? 'error' : 'success'} autoHideMs={6000}>{note.text}</Notice>}
      <div className={styles.actionsRow}>
        <Button type="submit" variant="secondary" loading={busy} disabled={!dirty}>{t.saveDetails}</Button>
      </div>
    </form>
  );
}

const DEFAULT_PICKER_FILTERS = { topic: '', difficulty: '', source: '', status: 'active' };

function QuestionsPanel({ assignment, items, onChanged }) {
  const isDraft = assignment.status === 'draft';
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Same filtering as the question bank (the course is fixed by the assignment).
  // Search text, filters and results deliberately survive adding/removing a
  // question (fixed by not unmounting this panel on qQ.reload() any more —
  // see AssignmentPage) and survive closing/reopening the picker too, so a
  // teacher picking several questions from the same search never loses it by
  // accident. The only resets are explicit: the "נקה סינון" button below.
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [f, setF] = useState(DEFAULT_PICKER_FILTERS);
  const resetFilters = () => { setSearchText(''); setSearch(''); setF(DEFAULT_PICKER_FILTERS); };
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText), 350); // live search, debounced
    return () => clearTimeout(timer);
  }, [searchText]);
  const topicsQ = useAsync(
    () => (picking ? fetchTopics(assignment.course_id) : Promise.resolve({ data: [], error: null })), [picking, assignment.course_id]);
  const topicList = topicsQ.data ?? [];
  const topicIds = f.topic ? descendantIds(topicList, f.topic) : [];
  const bank = useAsync(
    () => (picking
      ? fetchQuestions({ courseId: assignment.course_id, topicIds, difficulty: f.difficulty, sourceType: f.source, status: f.status, search })
      : Promise.resolve({ data: [], error: null })),
    [picking, search, assignment.course_id, topicIds.join(','), f.difficulty, f.source, f.status]);
  const setFilter = (key) => (e) => setF((v) => ({ ...v, [key]: e.target.value }));
  const statusOptions = [{ value: 'active', label: qt.activeStatuses },
    ...toOptions(QL.status).filter((o) => o.value !== 'archived')];

  const used = new Set(items.map((x) => x.question_id));
  const available = (bank.data ?? []).filter((q) => !used.has(q.id));

  async function run(fn) {
    setBusy(true);
    setError('');
    const { error: err } = await fn();
    setBusy(false);
    if (err) return setError(errors.generic);
    onChanged();
  }

  const move = (i, d) => {
    const ids = items.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    return run(() => reorderAssignmentQuestions(ids, new Map(items.map((x) => [x.id, x.position]))));
  };
  const nextPos = items.reduce((m, x) => Math.max(m, x.position), 0) + 1;

  return (
    <section className={styles.panel} aria-labelledby="questions-title">
      <h2 id="questions-title" className={styles.panelTitle}>{t.questions}</h2>
      <p className={styles.muted}>{isDraft ? t.questionsDraftNote : <><Lock size={14} aria-hidden="true" /> {t.questionsFrozenNote}</>}</p>
      {error && <p className={styles.errorNote} role="alert">{error}</p>}
      {items.length === 0 && <p className={styles.muted}>{t.noQuestions}</p>}
      <ol className={styles.qList}>
        {items.map((x, i) => {
          const title = isDraft ? x.question?.title : x.title;
          const hintCount = isDraft ? x.question?.question_hints?.[0]?.count ?? 0 : x.hint_count;
          const bankChanged = !isDraft && x.question && x.snapshot_at && new Date(x.question.updated_at) > new Date(x.snapshot_at);
          return (
            <li key={x.id} className={styles.qItem}>
              <div className={styles.qTop}>
                <span className={styles.qNum}>{i + 1}</span>
                <span className={styles.qTitle}>{title}</span>
                {isDraft && x.question?.status === 'draft' && <Badge tone="butter">{t.bankDraftWarning}</Badge>}
                {isDraft && (
                  <span className={styles.qActions}>
                    <button type="button" className={styles.iconBtn} disabled={busy || i === 0} onClick={() => move(i, -1)}
                      aria-label={`${common.moveUp}: ${title}`} title={common.moveUp}><ArrowUp size={17} /></button>
                    <button type="button" className={styles.iconBtn} disabled={busy || i === items.length - 1} onClick={() => move(i, 1)}
                      aria-label={`${common.moveDown}: ${title}`} title={common.moveDown}><ArrowDown size={17} /></button>
                    <button type="button" className={`${styles.iconBtn} ${styles.iconDanger}`} disabled={busy}
                      onClick={() => run(() => removeAssignmentQuestion(x.id))}
                      aria-label={`${t.remove}: ${title}`} title={t.remove}><X size={17} /></button>
                  </span>
                )}
              </div>
              {bankChanged && <p className={styles.note}>{t.bankChanged}</p>}
              <div className={styles.policies}>
                <Select label={`${t.hints} (${t.hintsCount(hintCount)})`} value={x.hint_policy} options={toOptions(AL.hintPolicy)}
                  disabled={busy || hintCount === 0} onChange={(e) => run(() => updateAssignmentQuestion(x.id, { hint_policy: e.target.value }))} />
                <Select label={t.solution} value={x.solution_policy} options={toOptions(AL.solutionPolicy)} disabled={busy}
                  onChange={(e) => run(() => updateAssignmentQuestion(x.id, { solution_policy: e.target.value }))} />
              </div>
            </li>
          );
        })}
      </ol>

      {isDraft && !picking && <Button variant="secondary" icon={Plus} onClick={() => setPicking(true)}>{t.addQuestions}</Button>}
      {isDraft && picking && (() => {
        const hasActiveFilters = Boolean(searchText || f.topic || f.difficulty || f.source || f.status !== 'active');
        return (
        <div className={styles.picker}>
          <div className={styles.pickerHead}>
            <h3 className={styles.pickerTitle}>{t.pickerFiltersTitle}</h3>
            <span className={styles.pickerHeadActions}>
              {hasActiveFilters && <Button variant="ghost" onClick={resetFilters}>{t.clearPickerFilters}</Button>}
              <Button variant="ghost" onClick={() => setPicking(false)}>{t.closePicker}</Button>
            </span>
          </div>
          <div className={styles.pickerFilters}>
            <div className={styles.full}>
              <TextField label={t.pickerSearch} type="search" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            </div>
            <div className={styles.full}>
              <Select label={qt.filterTopic} placeholder={common.all} value={f.topic} onChange={setFilter('topic')}
                options={flattenTree(buildTree(topicList.filter((x) => !x.is_archived)))
                  .map((x) => ({ value: x.id, label: `${'\u2003'.repeat(x.level - 1)}${x.title}` }))} />
            </div>
            <Select label={qt.filterDifficulty} placeholder={common.all} value={f.difficulty} onChange={setFilter('difficulty')}
              options={toOptions(QL.difficulty)} />
            <Select label={qt.filterSource} placeholder={common.all} value={f.source} onChange={setFilter('source')}
              options={toOptions(QL.sourceType)} />
            <Select label={qt.filterStatus} value={f.status} onChange={setFilter('status')} options={statusOptions} />
          </div>
          {bank.status === 'loading' && <LoadingState />}
          {bank.status === 'error' && <ErrorState message={errors.generic} onRetry={bank.reload} />}
          {bank.status === 'ready' && available.length === 0 && <p className={styles.muted}>{t.pickerEmpty}</p>}
          {bank.status === 'ready' && available.length > 0 && <p className={styles.muted}>{t.pickerCount(available.length)}</p>}
          <ul className={styles.pickList}>
            {available.map((q) => (
              <li key={q.id} className={styles.pickRow}>
                <span className={styles.pickText}>
                  <span className={styles.pickTitle}>{q.title}</span>
                  <span className={styles.pickMeta}>
                    <Badge tone="sky">{QL.difficulty[q.difficulty]}</Badge>
                    <Badge>{QL.sourceType[q.source_type]}{q.source_year ? ` ${q.source_year}` : ''}</Badge>
                    {q.status === 'draft' && <Badge tone="butter">{QL.status.draft}</Badge>}
                  </span>
                </span>
                <Button variant="secondary" icon={Plus} disabled={busy}
                  onClick={() => run(() => addAssignmentQuestion(assignment.id, q.id, nextPos))}>{t.add}</Button>
              </li>
            ))}
          </ul>
        </div>
        );
      })()}
    </section>
  );
}

function StudentsPanel({ assignment, recipients, enrolled, onChanged }) {
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const chosen = new Set(recipients.map((r) => r.student_id));
  const lang = assignment.programming_language;
  const mismatch = (e) => Boolean(lang) && (e.programming_language ?? null) !== lang && !chosen.has(e.student_id);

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
    <section className={styles.panel} aria-labelledby="students-title">
      <h2 id="students-title" className={styles.panelTitle}>{t.students}</h2>
      <p className={styles.muted}>{t.studentsExplain}</p>
      {enrolled.length === 0 && <p className={styles.muted}>{t.noEnrolled}</p>}
      <ul className={styles.studentList}>
        {enrolled.map((e) => (
          <li key={e.student_id}>
            <label className={`${styles.studentOption} ${chosen.has(e.student_id) ? styles.studentOn : ''}`}>
              <input type="checkbox" checked={chosen.has(e.student_id)} disabled={busyId === e.student_id || mismatch(e)}
                onChange={() => toggle(e.student_id)} />
              <span>{e.student?.full_name}</span>
              {mismatch(e) && <span className={styles.recipientLang}>{alt.recipientMismatch(langNames[e.programming_language] ?? '—')}</span>}
            </label>
          </li>
        ))}
      </ul>
      {error && <p className={styles.errorNote} role="alert">{error}</p>}
    </section>
  );
}

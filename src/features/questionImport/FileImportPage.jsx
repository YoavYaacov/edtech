import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCheck, FileJson, ListX, Upload, X } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import IconButton from '../../components/ui/IconButton';
import Notice from '../../components/ui/Notice';
import Select from '../../components/ui/Select';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { fileImport as t } from '../../i18n/he';
import { loadFile } from './loadFiles';
import { indexCourse } from './validate';
import { analyze, batchFiles, editQuestion, importItems, indexBank, replaceQuestion, summarize } from './model';
import { fetchBankQuestions, fetchCoursesWithTopics, fetchImportedFiles, finishBatch, probeImportTables } from './importApi';
import { runImport } from './runImport';
import ImportQuestionCard from './ImportQuestionCard';
import ImportBatches from './ImportBatches';
import styles from './fileImport.module.css';

const newId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const day = (iso) => new Date(iso).toLocaleDateString('he-IL');

// Direct import of hevanti-questions v1 files (made by the helpers in ChatGPT or Gemini). Everything is checked in the
// browser, the teacher looks, excludes and fixes, and only then the questions are saved as drafts through the M14 RPCs.
export default function FileImportPage() {
  const [base, setBase] = useState({ status: 'loading' }); // courses + whether M14 is there
  const [files, setFiles] = useState([]);
  const [reading, setReading] = useState(false);
  const [choices, setChoices] = useState(() => new Map());
  const [bank, setBank] = useState({ courseIds: '', rows: [] });
  const [imported, setImported] = useState([]);
  const [confirm, setConfirm] = useState(false);
  const [run, setRun] = useState(null); // { batchId, label, files, items, progress, result }
  const [batchesKey, setBatchesKey] = useState(0);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef(null);

  async function loadBase() {
    setBase({ status: 'loading' });
    const [c, ready] = await Promise.all([fetchCoursesWithTopics(), probeImportTables()]);
    if (c.error) { setBase({ status: 'error' }); return; }
    setBase({ status: 'ready', raw: c.data, courses: c.data.map(indexCourse), ready: !!ready.data });
  }
  useEffect(() => { loadBase(); }, []);

  const courses = base.courses ?? [];
  const analysis = useMemo(
    () => (base.status === 'ready' ? analyze(files, courses, indexBank(bank.rows), imported, choices) : []),
    [files, courses, bank, imported, choices, base.status]);
  const sum = summarize(analysis);

  // the bank of every course a file points to, for the duplicate check (read only)
  const courseIds = [...new Set(analysis.map((a) => a.course?.id).filter(Boolean))].sort().join(',');
  useEffect(() => {
    if (!courseIds || courseIds === bank.courseIds) return;
    fetchBankQuestions(courseIds.split(',')).then(({ data }) => setBank({ courseIds, rows: data ?? [] }));
  }, [courseIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const shas = files.map((f) => f.sha256).filter(Boolean).sort().join(',');
  useEffect(() => {
    if (!base.ready || !shas) { setImported([]); return; }
    fetchImportedFiles(shas.split(',')).then(({ data }) => setImported(data ?? []));
  }, [shas, base.ready, batchesKey]);

  async function addFiles(list) {
    const picked = [...(list ?? [])];
    if (!picked.length) return;
    setReading(true);
    const loaded = [];
    for (const f of picked) {
      const r = await loadFile(f);
      loaded.push({ id: newId(), name: r.name ?? f.name, sha256: r.sha256 ?? null, data: r.data ?? null, images: r.images ?? {}, loadError: r.error ?? null, courseOverride: null });
    }
    setFiles((prev) => [...prev, ...loaded]);
    setReading(false);
    setRun(null);
  }

  const setFile = (id, fn) => setFiles((prev) => prev.map((f) => (f.id === id ? fn(f) : f)));
  const choose = (keys, value) => setChoices((prev) => { const m = new Map(prev); keys.forEach((k) => m.set(k, value)); return m; });
  const removeFile = (id) => { setFiles((prev) => prev.filter((f) => f.id !== id)); setRun(null); };

  async function start(again) {
    setConfirm(false);
    const items = again ? again.items : importItems(analysis);
    const batchId = again ? again.batchId : newId();
    const label = again ? again.label : files.filter((f) => !f.loadError).map((f) => f.name).join(', ').slice(0, 200);
    const bf = again ? again.files : batchFiles(analysis);
    const state = { batchId, label, files: bf, items, progress: { done: 0, total: items.length }, result: null };
    setRun(state);
    const result = await runImport({ batchId, label, files: bf, items, onProgress: (p) => setRun((r) => ({ ...r, progress: p })) });
    setRun({ ...state, result, progress: { done: items.length, total: items.length } });
    setBatchesKey((k) => k + 1);
    if (result.ok) {
      setFiles([]); setChoices(new Map());
    }
  }
  async function finishNow() {
    const r = await finishBatch(run.batchId);
    if (!r.error) { setFiles([]); setChoices(new Map()); setRun(null); setBatchesKey((k) => k + 1); }
  }

  const busy = run && !run.result;

  return (
    <div className={styles.page}>
      <PageHeader title={t.title} subtitle={t.subtitle} back={{ to: '/teacher/questions', label: t.back }} />

      {base.status === 'loading' && <LoadingState />}
      {base.status === 'error' && <ErrorState message={t.loadFailed} onRetry={loadBase} />}
      {base.status === 'ready' && (
        <>
          {!base.ready && <Notice tone="warning">{t.notReady}</Notice>}

          <label className={`${styles.drop} ${drag ? styles.dropOn : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); if (!busy) addFiles(e.dataTransfer.files); }}>
            <input ref={inputRef} type="file" multiple accept=".json,.zip,application/json,application/zip" className={styles.fileInput}
              disabled={busy} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <Upload size={26} aria-hidden="true" />
            <span className={styles.dropText}>{reading ? t.reading : t.drop}</span>
            <span className={styles.dropHint}>{t.dropHint}</span>
          </label>

          {files.length > 0 && (
            <div className={styles.summary} aria-live="polite">
              <Badge tone="sky">{t.sumFiles(sum.files)}</Badge>
              <Badge tone="lavender">{t.sumQuestions(sum.questions)}</Badge>
              <Badge tone="mint">{t.sumIncluded(sum.included)}</Badge>
              {sum.errors > 0 && <Badge tone="rose">{t.sumErrors(sum.errors)}</Badge>}
              {sum.duplicates > 0 && <Badge tone="butter">{t.sumDup(sum.duplicates)}</Badge>}
            </div>
          )}

          {analysis.map((a) => (
            <FileBlock key={a.file.id} a={a} courses={courses} raw={base.raw} disabled={!!busy}
              onRemove={() => removeFile(a.file.id)}
              onCourse={(id) => setFile(a.file.id, (f) => ({ ...f, courseOverride: id || null }))}
              onChoose={choose}
              onEdit={(i, patch) => setFile(a.file.id, (f) => ({ ...f, data: editQuestion(f.data, i, patch) }))}
              onReplace={(i, q) => setFile(a.file.id, (f) => ({ ...f, data: replaceQuestion(f.data, i, q) }))} />
          ))}

          {run && <RunReport run={run} onRetry={() => start(run)} onFinish={finishNow} />}

          {base.ready && <ImportBatches reloadKey={batchesKey} />}

          {files.length > 0 && (
            <div className={styles.bar}>
              <span className={styles.barNote}>{busy ? t.progress(run.progress.done, run.progress.total) : t.sumIncluded(sum.included)}</span>
              <Button icon={FileJson} disabled={!base.ready || sum.included === 0 || !!busy} loading={!!busy} onClick={() => setConfirm(true)}>
                {t.importBtn(sum.included)}
              </Button>
            </div>
          )}

          <ConfirmDialog open={confirm} title={t.confirmTitle} body={t.confirmBody(sum.included, batchFiles(analysis).length)}
            confirmLabel={t.confirm} onConfirm={() => start(null)} onCancel={() => setConfirm(false)} />
        </>
      )}
    </div>
  );
}

function FileBlock({ a, courses, raw, disabled, onRemove, onCourse, onChoose, onEdit, onReplace }) {
  const ok = a.questions.filter((q) => !q.blocked).map((q) => q.key);
  const rawCourse = a.course ? raw.find((c) => c.id === a.course.id) : null;
  const fileErrors = a.fileIssues.filter((x) => x.level === 'error');
  const fileWarnings = a.fileIssues.filter((x) => x.level !== 'error');
  const n = a.questions.filter((q) => q.included).length;
  return (
    <section className={styles.file}>
      <header className={styles.fileHead}>
        <FileJson size={20} aria-hidden="true" className={styles.fileIcon} />
        <div className={styles.fileName}>
          <strong>{a.file.name}</strong>
          <span className={styles.muted}>
            {a.course ? t.courseOf(a.course.title) : ''}{a.questions.length ? ` · ${t.sumQuestions(a.questions.length)} · ${t.sumIncluded(n)}` : ''}
          </span>
        </div>
        <div className={styles.fileActions}>
          {ok.length > 0 && <IconButton icon={CheckCheck} label={t.includeAll} disabled={disabled} onClick={() => onChoose(ok, true)} />}
          {ok.length > 0 && <IconButton icon={ListX} label={t.excludeAll} disabled={disabled} onClick={() => onChoose(a.questions.map((q) => q.key), false)} />}
          <IconButton icon={X} label={t.removeFile} disabled={disabled} onClick={onRemove} />
        </div>
      </header>

      {a.loadError && <Notice tone="error">{a.loadError}</Notice>}
      {(fileErrors.length > 0 || fileWarnings.length > 0) && (
        <ul className={styles.issues}>
          {[...fileErrors, ...fileWarnings].map((x, i) => (
            <li key={i} data-level={x.level}><span className={styles.where}>{x.where}</span>{x.msg}</li>
          ))}
        </ul>
      )}
      {!a.loadError && a.file.data?.format === 'hevanti-questions' && (!a.course || a.file.courseOverride) && (
        <div className={styles.coursePick}>
          <Select label={t.course} placeholder={t.pickCourse} value={a.file.courseOverride ?? ''}
            options={courses.map((c) => ({ value: c.id, label: c.title }))} onChange={(e) => onCourse(e.target.value)} />
        </div>
      )}
      {a.alreadyImported && <Notice tone="info">{t.alreadyImported(day(a.alreadyImported))}</Notice>}
      {a.dupOfFile && <Notice tone="info">{t.sameFile(a.dupOfFile)}</Notice>}

      {a.questions.length > 0 && (
        <ol className={styles.qList}>
          {a.questions.map((x) => (
            <ImportQuestionCard key={x.key} x={x} file={a.file} course={a.course} rawCourse={rawCourse} disabled={disabled}
              onToggle={(v) => onChoose([x.key], v)} onEdit={(patch) => onEdit(x.index, patch)} onReplace={(q) => onReplace(x.index, q)} />
          ))}
        </ol>
      )}
    </section>
  );
}

function RunReport({ run, onRetry, onFinish }) {
  const r = run.result;
  if (!r) {
    const pct = run.progress.total ? Math.round((run.progress.done / run.progress.total) * 100) : 0;
    return (
      <div className={styles.run} role="status">
        <div className={styles.progress}><span style={{ width: `${pct}%` }} /></div>
        <span className={styles.muted}>{t.progress(run.progress.done, run.progress.total)}{run.progress.current ? ` · ${run.progress.current}` : ''}</span>
      </div>
    );
  }
  if (r.startError) return <Notice tone="error" action={<Button variant="secondary" onClick={onRetry}>{t.retry}</Button>}>{t.startFailed(r.startError)}</Notice>;
  const existing = r.done.filter((d) => d.existing).length;
  return (
    <div className={styles.run}>
      <Notice tone={r.ok ? 'success' : 'warning'}>
        {r.ok ? t.doneAll(r.done.length) : t.doneSome(r.done.length, r.failed.filter((x) => x.key).length)}
        {existing > 0 && ` ${t.existingNote(existing)}`}
      </Notice>
      {r.failed.length > 0 && (
        <>
          <h3 className={styles.h3}>{t.failedTitle}</h3>
          <ul className={styles.issues}>
            {r.failed.map((f, i) => <li key={i} data-level="error"><span className={styles.where}>{f.title || f.fileName}</span>{f.message}</li>)}
          </ul>
          <div className={styles.row}>
            <Button onClick={onRetry}>{t.retry}</Button>
            {r.done.length > 0 && <Button variant="ghost" onClick={onFinish}>{t.finishAnyway}</Button>}
          </div>
        </>
      )}
      {r.imageProblems.length > 0 && (
        <>
          <h3 className={styles.h3}>{t.imageProblems}</h3>
          <ul className={styles.issues}>
            {r.imageProblems.map((f, i) => <li key={i} data-level="warning"><span className={styles.where}>{f.title}</span>{f.message}</li>)}
          </ul>
        </>
      )}
      {r.ok && <Button variant="secondary" to="/teacher/questions?status=draft">{t.toBank}</Button>}
    </div>
  );
}

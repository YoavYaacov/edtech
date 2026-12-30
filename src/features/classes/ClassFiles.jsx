import { useEffect, useRef, useState } from 'react';
import { Check, File as FileIcon, FileImage, FileSpreadsheet, FileText, Pencil, Presentation, Trash2, Upload, X } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import ActionMenu from '../../components/ui/ActionMenu';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Notice from '../../components/ui/Notice';
import TextField from '../../components/ui/TextField';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useAsync } from '../../lib/useAsync';
import { ACCEPT, MAX_FILES, detectFile, formatSize, kindOf, listClassFiles, openClassFile, removeClassFile, renameClassFile, uploadClassFile } from './classFilesApi';
import { classEnv as t, errors } from '../../i18n/he';
import styles from './classPage.module.css';
import { useFileViewer } from './FileViewer';
import { forClass, useLiveRefresh } from '../../lib/live';

const ICONS = { pdf: FileText, image: FileImage, sheet: FileSpreadsheet, slides: Presentation, doc: FileIcon };
export const FileKindIcon = ({ mime, size = 16, plain = false }) => { const I = ICONS[kindOf(mime)]; return <I size={size} aria-hidden="true" className={plain ? undefined : styles.linkIcon} />; };
const shortDate = (iso) => new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' }).format(new Date(iso));

// The class's files (✅ Yoav 14.12, decision 5): only the teacher uploads (PDF, pictures, Word, PowerPoint, Excel, up to 20MB);
// students open them. Upload by the button or by dragging files onto the list. Rename and delete sit in each row's menu.
// initialFiles: files picked from the class page card's upload shortcut; they are uploaded as soon as the list is in.
export default function ClassFiles({ classId, isTeacher, initialFiles }) {
  const list = useAsync(() => listClassFiles(classId), [classId]);
  useLiveRefresh(['files'], list.reload, { filter: forClass(classId) }); // live updates (M20)
  const [uploading, setUploading] = useState([]); // names being uploaded right now
  const [renaming, setRenaming] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState([]);
  const [over, setOver] = useState(false);
  const input = useRef(null);
  const started = useRef(false);
  const viewer = useFileViewer();
  useEffect(() => {
    if (started.current || !isTeacher || !initialFiles?.length || list.status === 'loading' || list.status === 'error') return;
    started.current = true;
    upload(initialFiles);
  });

  if (list.status === 'loading') return <LoadingState />;
  if (list.status === 'error') return <ErrorState message={errors.generic} onRetry={list.reload} />;
  const files = list.data ?? [];

  async function upload(picked) {
    const all = [...picked]; if (!all.length) return;
    const bad = []; const good = [];
    const checks = await Promise.all(all.map(detectFile));
    all.forEach((f, i) => { const c = checks[i]; if (c.reason) bad.push(t.fileErrors[c.reason](f.name)); else good.push(f); });
    const room = Math.max(0, MAX_FILES - files.length);
    if (good.length > room) { bad.push(t.fileErrors.limit()); good.splice(room); }
    setProblems(bad);
    setUploading(good.map((f) => f.name));
    for (const f of good) {
      const { data, error } = await uploadClassFile(classId, f);
      if (error || !data?.ok) bad.push(t.fileErrors[data?.reason]?.(f.name) ?? t.fileErrors.failed(f.name));
      setUploading((u) => u.filter((n) => n !== f.name));
    }
    setProblems([...bad]);
    await list.reload();
  }
  async function act(fn) {
    setBusy(true); setProblems([]);
    const { data, error } = await fn();
    setBusy(false);
    if (error || data?.ok === false) { setProblems([t.fileErrors[data?.reason]?.('') ?? errors.generic]); return false; }
    await list.reload();
    return true;
  }
  async function open(f) {
    if (kindOf(f.mime_type) === 'pdf') { viewer.open(f); return; }
    const { error } = await openClassFile(f.path);
    if (error) setProblems([t.fileErrors.open]);
  }

  const drop = isTeacher ? {
    onDragOver: (e) => { if ([...(e.dataTransfer?.types ?? [])].includes('Files')) { e.preventDefault(); setOver(true); } },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
    onDrop: (e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); },
  } : {};

  return (
    <div className={`${styles.stack} ${over ? styles.dropOver : ''}`} {...drop}>
      {isTeacher && (
        <div className={styles.uploadBar}>
          <IconButton icon={Upload} label={t.uploadFiles} variant="secondary" loading={uploading.length > 0} onClick={() => input.current?.click()} />
          <span className={styles.quiet}>{over ? t.dropNow : t.dropHint}</span>
          <input ref={input} type="file" multiple accept={ACCEPT} hidden data-testid="file-input"
            onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
        </div>
      )}
      {problems.length > 0 && <Notice tone="error">{problems.map((p) => <div key={p}>{p}</div>)}</Notice>}
      {files.length === 0 && !uploading.length ? <p className={styles.quiet}>{isTeacher ? t.noFilesTeacher : t.noFiles}</p> : (
        <ul className={`${styles.rows} motion-stagger`}>
          {uploading.map((n) => (
            <li key={`up-${n}`} className={styles.row} aria-busy="true">
              <Upload size={16} aria-hidden="true" className={styles.linkIcon} />
              <span className={`${styles.rowTitle} ${styles.clamp}`}>{n}</span>
              <span className={styles.date}>{t.uploading}</span>
            </li>
          ))}
          {files.map((f) => (renaming === f.id ? (
            <li key={f.id} className={styles.formRow}>
              <RenameForm initial={f.title} busy={busy} onCancel={() => setRenaming(null)}
                onSave={async (title) => { if (await act(() => renameClassFile(f.id, title))) setRenaming(null); }} />
            </li>
          ) : (
            <li key={f.id} className={styles.row}>
              <FileKindIcon mime={f.mime_type} />
              <button type="button" className={`${styles.rowTitle} ${styles.clamp} ${styles.linkButton}`} onClick={() => open(f)}>{f.title}</button>
              <span className={styles.date} title={t.fileMeta(formatSize(f.size_bytes), shortDate(f.created_at))}>
                {formatSize(f.size_bytes)} · {shortDate(f.created_at)}
              </span>
              {isTeacher && (
                <ActionMenu label={t.fileActions(f.title)} items={[
                  { label: t.renameFile, icon: Pencil, onSelect: () => { setProblems([]); setRenaming(f.id); } },
                  { label: t.deleteFile, icon: Trash2, danger: true, onSelect: () => setRemoving(f) },
                ]} />
              )}
            </li>
          )))}
        </ul>
      )}
      <ConfirmDialog open={!!removing} danger busy={busy} title={t.deleteFileTitle(removing?.title ?? '')} body={t.deleteFileBody}
        confirmLabel={t.deleteFile} onCancel={() => setRemoving(null)}
        onConfirm={async () => { await act(() => removeClassFile(removing.id)); setRemoving(null); }} />
      {viewer.node}
    </div>
  );
}

function RenameForm({ initial, busy, onSave, onCancel }) {
  const [title, setTitle] = useState(initial);
  const [bad, setBad] = useState(false);
  return (
    <form className={styles.linkForm} noValidate onSubmit={(e) => { e.preventDefault(); if (!title.trim()) { setBad(true); return; } onSave(title.trim()); }}>
      <TextField label={t.fileTitle} value={title} maxLength={200} autoFocus onChange={(e) => setTitle(e.target.value)}
        error={bad ? t.fileErrors.bad_title('') : undefined} />
      <div className={styles.formActions}>
        <IconButton icon={Check} label={t.saveFileTitle} variant="primary" type="submit" loading={busy} />
        <IconButton icon={X} label={t.cancel} onClick={onCancel} disabled={busy} />
      </div>
    </form>
  );
}

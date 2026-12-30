import { Fragment, useState } from 'react';
import { Check, CirclePlay, ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import ActionMenu from '../../components/ui/ActionMenu';
import { DragHandle, arrayMove, useDragSort, usePendingOrder } from '../../components/ui/DragSort';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Notice from '../../components/ui/Notice';
import SmartLink from '../../components/media/SmartLink';
import { parseYouTube } from '../../components/media/youtube';
import { InlineVideoContext, InlineVideoSlot, useInlineVideo } from '../../components/media/InlineVideo';
import TextField from '../../components/ui/TextField';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useAsync } from '../../lib/useAsync';
import { addClassLink, deleteClassLink, listClassLinks, reorderClassLinks, updateClassLink } from './classesApi';
import { hostOf, normalizeUrl } from './classLinks';
import { classEnv as t, errors } from '../../i18n/he';
import styles from './classPage.module.css';
import { forClass, useLiveRefresh } from '../../lib/live';

// The class's fixed links (✅ Yoav 14.12, decision 7): the teacher manages them, students only open them.
// A YouTube video plays in a frame that opens right under its row (Yoav 23.12); other links open in a new tab.
// The teacher reorders by dragging the three-bar handle; edit and delete sit in each row's "more" menu.
export default function ClassLinks({ classId, isTeacher, startAdding = false }) {
  const list = useAsync(() => listClassLinks(classId), [classId]);
  useLiveRefresh(['links'], list.reload, { filter: forClass(classId) }); // live updates (M20)
  const [editing, setEditing] = useState(startAdding ? 'new' : null); // null | 'new' | link id
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = usePendingOrder();
  const player = useInlineVideo();
  const sort = useDragSort((_, from, to) => {
    const next = arrayMove((list.data ?? []).map((l) => l.id), from, to);
    pending.hold('', next, act(() => reorderClassLinks(classId, next)));
  }, { disabled: busy });

  if (list.status === 'loading') return <LoadingState />;
  if (list.status === 'error') return <ErrorState message={errors.generic} onRetry={list.reload} />;
  const links = pending.apply('', list.data ?? [], (l) => l.id);

  async function act(fn) {
    setBusy(true); setError('');
    const { data, error: err } = await fn();
    setBusy(false);
    if (err) { setError(errors.generic); return false; }
    if (data && data.ok === false) { setError(t.linkErrors[data.reason] ?? errors.generic); await list.reload(); return false; }
    await list.reload();
    return true;
  }

  return (
    <div className={styles.stack}>
      {isTeacher && editing !== 'new' && (
        <div><IconButton icon={Plus} label={t.addLink} variant="secondary" onClick={() => { setError(''); setEditing('new'); }} /></div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {editing === 'new' && (
        <LinkForm busy={busy} onCancel={() => setEditing(null)}
          onSave={async (title, url) => { if (await act(() => addClassLink(classId, title, url))) setEditing(null); }} />
      )}
      {links.length === 0 ? <p className={styles.quiet}>{isTeacher ? t.noLinksTeacher : t.noLinks}</p> : (
        <InlineVideoContext.Provider value={player.ctx}>
        <ul className={styles.rows}>
          {links.map((l, i) => (editing === l.id ? (
            <li key={l.id} className={styles.formRow}>
              <LinkForm initial={l} busy={busy} onCancel={() => setEditing(null)}
                onSave={async (title, url) => { if (await act(() => updateClassLink(l.id, title, url))) setEditing(null); }} />
            </li>
          ) : (
            <Fragment key={l.id}>
            <li className={styles.row} {...sort.item('', i)}>
              {isTeacher && links.length > 1 && <DragHandle sort={sort} index={i} count={links.length} label={l.title} disabled={busy} />}
              {parseYouTube(l.url)
                ? <CirclePlay size={16} aria-hidden="true" className={styles.linkIcon} />
                : <ExternalLink size={16} aria-hidden="true" className={styles.linkIcon} />}
              <SmartLink className={`${styles.rowTitle} ${styles.clamp}`} href={l.url} title={l.title}>{l.title}</SmartLink>
              <span className={styles.date} dir="ltr">{hostOf(l.url)}</span>
              {isTeacher && (
                <ActionMenu label={t.linkActions(l.title)} items={[
                  { label: t.editLink, icon: Pencil, onSelect: () => { setError(''); setEditing(l.id); } },
                  { label: t.deleteLink, icon: Trash2, danger: true, onSelect: () => setRemoving(l) },
                ]} />
              )}
            </li>
            {player.current?.href === l.url && (
              <li className={styles.playerRow}><InlineVideoSlot player={player} bare /></li>
            )}
            </Fragment>
          )))}
        </ul>
        </InlineVideoContext.Provider>
      )}
      <ConfirmDialog open={!!removing} danger busy={busy} title={t.deleteLinkTitle(removing?.title ?? '')} body={t.deleteLinkBody}
        confirmLabel={t.deleteLink} onCancel={() => setRemoving(null)}
        onConfirm={async () => { await act(() => deleteClassLink(removing.id)); setRemoving(null); }} />
    </div>
  );
}

function LinkForm({ initial, busy, onSave, onCancel }) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [url, setUrl] = useState(initial?.url ?? '');
  const [why, setWhy] = useState('');
  function submit(e) {
    e.preventDefault();
    if (!title.trim()) { setWhy('bad_title'); return; }
    const n = normalizeUrl(url);
    if (n.reason) { setWhy(n.reason); return; }
    setWhy('');
    onSave(title.trim(), n.url);
  }
  return (
    <form className={styles.linkForm} onSubmit={submit} noValidate>
      <TextField label={t.linkTitle} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)}
        error={why === 'bad_title' ? t.linkErrors.bad_title : undefined} autoFocus />
      <TextField label={t.linkUrl} value={url} dir="ltr" inputMode="url" placeholder="https://" onChange={(e) => setUrl(e.target.value)}
        error={why && why !== 'bad_title' ? t.linkErrors[why] : undefined} />
      <div className={styles.formActions}>
        <IconButton icon={Check} label={initial ? t.saveLink : t.addLink} variant="primary" type="submit" loading={busy} />
        <IconButton icon={X} label={t.cancel} onClick={onCancel} disabled={busy} />
      </div>
    </form>
  );
}

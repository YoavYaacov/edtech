import { useEffect, useState } from 'react';
import { RotateCcw, Undo2 } from 'lucide-react';
import Badge from '../../components/ui/Badge';
import Collapsible from '../../components/ui/Collapsible';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import IconButton from '../../components/ui/IconButton';
import Notice from '../../components/ui/Notice';
import { fileImport as t } from '../../i18n/he';
import { fetchBatches, restoreBatch, undoBatch } from './importApi';
import { explainError } from './runImport';
import styles from './fileImport.module.css';

const TONE = { importing: 'butter', done: 'mint', undone: 'neutral' };
const len = (v) => (Array.isArray(v) ? v.length : Number(v ?? 0));

// Earlier imports, newest first, with a controlled undo (archives what no assignment uses) and a way back.
export default function ImportBatches({ reloadKey }) {
  const [rows, setRows] = useState(null);
  const [ask, setAsk] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  async function load() {
    const { data } = await fetchBatches();
    setRows(data ?? []);
  }
  useEffect(() => { load(); }, [reloadKey]);

  async function undo() {
    setBusy(true);
    const r = await undoBatch(ask.id);
    setBusy(false); setAsk(null);
    setMsg(r.error ? { tone: 'error', text: explainError(r.error) } : { tone: 'success', text: t.undoDone(len(r.data.archived), len(r.data.in_use)) });
    load();
  }
  async function restore(b) {
    const r = await restoreBatch(b.id);
    setMsg(r.error ? { tone: 'error', text: explainError(r.error) } : { tone: 'success', text: t.restoreDone(r.data.restored ?? 0) });
    load();
  }

  if (!rows) return null;
  return (
    <Collapsible title={t.batchesTitle} meta={rows.length || null} storageKey="file-import-batches" defaultOpen={false} tone="sky">
      {msg && <Notice tone={msg.tone} autoHideMs={6000}>{msg.text}</Notice>}
      {rows.length === 0 ? <p className={styles.muted}>{t.batchesNone}</p> : (
        <ul className={styles.batches}>
          {rows.map((b) => (
            <li key={b.id} className={styles.batch}>
              <div className={styles.batchText}>
                <span className={styles.batchLabel}>{b.label}</span>
                <span className={styles.muted}>
                  {new Date(b.created_at).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })} · {t.batchCount(b.question_import_items?.[0]?.count ?? 0)}
                </span>
              </div>
              <Badge tone={TONE[b.status]}>{t.batchStatus[b.status]}</Badge>
              {b.status !== 'undone'
                ? <IconButton icon={Undo2} label={t.undo} onClick={() => setAsk(b)} />
                : <IconButton icon={RotateCcw} label={t.restore} onClick={() => restore(b)} />}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog open={!!ask} title={t.undoTitle} body={t.undoBody} confirmLabel={t.undo} danger busy={busy}
        onConfirm={undo} onCancel={() => setAsk(null)} />
    </Collapsible>
  );
}

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import Button from '../../components/ui/Button';
import TextField from '../../components/ui/TextField';
import QuestionImages from '../../components/media/QuestionImages';
import { ACCEPT, prepareImage } from './imageFile';
import { MAX_IMAGES } from './questionImagesApi';
import { questionImages as t } from '../../i18n/he';
import styles from './questions.module.css';

let seq = 0;
const nextKey = () => `new-${(seq += 1)}`;

const hasFiles = (dt) => Boolean(dt) && [...(dt.types ?? [])].includes('Files');
const imageFilesOf = (dt) => [...(dt?.files ?? [])].filter((f) => f.type?.startsWith('image/'));
const isEditable = (el) => Boolean(el) && (el.isContentEditable || /^(INPUT|TEXTAREA|MATH-FIELD)$/i.test(el.tagName ?? '')
  || Boolean(el.closest?.('[contenteditable="true"], .cm-editor, math-field')));

// The images block of the question editor. Pure list editing: nothing is uploaded here; the page saves the list
// together with the question (applyImageChanges), so "save" keeps meaning save.
// Three ways in: drag a file onto the page, paste an image (Ctrl+V) anywhere in the editor, or choose a file.
// A pasted image goes into the list at once, with its preview. A paste that carries text into a text field stays a
// text paste (Word and Excel put a picture of the text on the clipboard too).
// items: [{ key, id?, path?, url?, alt_text, width, height, blob?, type?, removed? }]
// scope: set for a part's images. The part's card carries data-image-scope={scope}; a drop onto that card, or a paste
// while the focus is inside it, goes to the part. Without scope (the question's own images) everything else goes here.
// compact: no drop zone row, only an icon button (with addLabel as its tooltip) and the list.
export const imageScopeOf = (el) => el?.closest?.('[data-image-scope]')?.getAttribute('data-image-scope') ?? null;

export default function QuestionImagesEditor({ items, onChange, scope = null, compact = false, addLabel, testId = 'part-images' }) {
  const input = useRef(null);
  const [replaceKey, setReplaceKey] = useState(null);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [dragging, setDragging] = useState(false);
  const shown = items.filter((x) => !x.removed);
  const full = shown.length >= MAX_IMAGES;
  // the window listeners below outlive a render: they read the newest list through this ref
  const latest = useRef({ items, onChange });
  latest.current = { items, onChange };

  function pick(forKey = null) { setProblem(''); setNote(''); setReplaceKey(forKey); input.current?.click(); }

  async function addFiles(files, forKey = null) {
    if (!files.length) return;
    let list = latest.current.items; let msg = ''; let added = 0;
    for (const f of files) {
      const room = MAX_IMAGES - list.filter((x) => !x.removed).length + (forKey ? 1 : 0);
      if (room <= 0) { msg = t.limit(MAX_IMAGES); break; }
      const r = await prepareImage(f);
      if (!r.ok) { msg = r.reason === 'size' ? t.tooBig : t.badType; continue; }
      const item = { key: nextKey(), url: r.url, blob: r.blob, type: r.type, width: r.width, height: r.height, alt_text: '' };
      if (forKey) {
        const old = list.find((x) => x.key === forKey);
        const at = list.indexOf(old);
        item.alt_text = old?.alt_text ?? '';
        list = old?.id ? [...list.slice(0, at), item, ...list.slice(at).map((x) => (x === old ? { ...x, removed: true } : x))]
          : list.map((x) => (x === old ? item : x));
        forKey = null; // only the first file replaces
      } else list = [...list, item];
      added += 1;
    }
    setProblem(msg);
    setNote(added ? t.added(added) : '');
    latest.current = { ...latest.current, items: list };
    latest.current.onChange(list);
  }

  async function onFiles(e) {
    const files = [...(e.target.files ?? [])]; e.target.value = '';
    const forKey = replaceKey; setReplaceKey(null);
    await addFiles(files, forKey);
  }

  // paste (Ctrl+V / long-press "paste") and dropping a file anywhere on the page while the editor is open
  useEffect(() => {
    const mine = (e) => imageScopeOf(e.target) === scope;
    let shownDrag = false;
    const showDrag = (v) => { if (v !== shownDrag) { shownDrag = v; setDragging(v); } };
    const onPaste = (e) => {
      if (!mine(e)) return;
      const files = imageFilesOf(e.clipboardData);
      if (!files.length) return;
      const text = e.clipboardData.getData?.('text/plain') ?? '';
      if (text.trim() && isEditable(e.target)) return; // a text paste into a text field stays a text paste
      e.preventDefault();
      setProblem(''); addFiles(files);
    };
    const onDragEnter = (e) => { if (hasFiles(e.dataTransfer)) showDrag(mine(e)); };
    const onDragOver = (e) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      showDrag(mine(e));
    };
    const onDragLeave = (e) => { if (hasFiles(e.dataTransfer) && !e.relatedTarget) showDrag(false); }; // left the window
    const onDrop = (e) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault(); // never let the browser open the file instead of the editor
      showDrag(false);
      if (!mine(e)) return;
      const all = [...(e.dataTransfer.files ?? [])];
      if (!all.length) return;
      setProblem(''); addFiles(all);
    };
    document.addEventListener('paste', onPaste, true);
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('paste', onPaste, true);
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [scope]); // eslint-disable-line react-hooks/exhaustive-deps

  function remove(key) {
    setNote('');
    onChange(items.flatMap((x) => (x.key !== key ? [x] : x.id ? [{ ...x, removed: true }] : [])));
  }
  const setAlt = (key) => (e) => onChange(items.map((x) => (x.key === key ? { ...x, alt_text: e.target.value } : x)));

  const input_ = <input ref={input} type="file" accept={ACCEPT} multiple={!replaceKey} hidden onChange={onFiles} data-testid="question-image-input" />;
  const list = shown.length > 0 && (
    <ul className={`${styles.imageList} ${compact ? styles.imageListCompact : ''}`}>
      {shown.map((x, i) => (
        <li key={x.key} className={styles.imageRow}>
          <div className={styles.imageThumb}><QuestionImages items={[x]} /></div>
          <div className={styles.imageFields}>
            <TextField label={t.altLabel(i + 1)} hint={compact ? undefined : t.altHint} value={x.alt_text} onChange={setAlt(x.key)} maxLength={500} />
            <div className={styles.imageActions}>
              {compact ? (
                <>
                  <IconButton icon={RefreshCw} label={t.replaceN(i + 1)} onClick={() => pick(x.key)} />
                  <IconButton icon={Trash2} variant="danger" label={t.removeN(i + 1)} onClick={() => remove(x.key)} />
                </>
              ) : (
                <>
                  <Button type="button" variant="ghost" icon={RefreshCw} onClick={() => pick(x.key)}>{t.replace}</Button>
                  <Button type="button" variant="ghost" icon={Trash2} onClick={() => remove(x.key)}>{t.remove}</Button>
                </>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );

  if (compact) {
    return (
      <div className={styles.imagesCompact} data-dragging={(dragging && !full) || undefined} data-testid={testId}>
        {list}
        <div className={styles.imagesCompactBar}>
          <IconButton icon={ImagePlus} label={full ? t.limit(MAX_IMAGES) : (addLabel ?? t.add)} onClick={() => pick()} disabled={full} />
          {dragging && !full && <span className={styles.muted}>{t.dropNow}</span>}
        </div>
        {input_}
        {problem && <p className={styles.saveError} role="alert">{problem}</p>}
        <p className="visually-hidden" aria-live="polite">{note}</p>
      </div>
    );
  }

  return (
    <div className={styles.imagesBlock}>
      <span className={styles.fieldLabel}>{t.title}</span>
      <div className={styles.dropZone} data-dragging={(dragging && !full) || undefined} data-full={full || undefined} data-testid="question-image-drop">
        <ImagePlus size={22} aria-hidden="true" className={styles.dropIcon} />
        <span className={styles.dropText}>
          {full ? <span>{t.limit(MAX_IMAGES)}</span> : (
            <>
              <span>{dragging ? t.dropNow : t.dropOrPaste}</span>
              <span className={styles.muted}>{t.hint}</span>
            </>
          )}
        </span>
        <Button type="button" variant="secondary" onClick={() => pick()} disabled={full}>{t.add}</Button>
      </div>
      {input_}
      {problem && <p className={styles.saveError} role="alert">{problem}</p>}
      <p className="visually-hidden" aria-live="polite">{note}</p>
      {list}
    </div>
  );
}

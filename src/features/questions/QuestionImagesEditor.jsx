import { useRef, useState } from 'react';
import { ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import Button from '../../components/ui/Button';
import TextField from '../../components/ui/TextField';
import QuestionImages from '../../components/media/QuestionImages';
import { ACCEPT, prepareImage } from './imageFile';
import { MAX_IMAGES } from './questionImagesApi';
import { questionImages as t } from '../../i18n/he';
import styles from './questions.module.css';

let seq = 0;
const nextKey = () => `new-${(seq += 1)}`;

// The images block of the question editor. Pure list editing: nothing is uploaded here; the page saves the list
// together with the question (applyImageChanges), so "save" keeps meaning save.
// items: [{ key, id?, path?, url?, alt_text, width, height, blob?, type?, removed? }]
export default function QuestionImagesEditor({ items, onChange }) {
  const input = useRef(null);
  const [replaceKey, setReplaceKey] = useState(null);
  const [problem, setProblem] = useState('');
  const shown = items.filter((x) => !x.removed);
  const full = shown.length >= MAX_IMAGES;

  function pick(forKey = null) { setProblem(''); setReplaceKey(forKey); input.current?.click(); }

  async function onFiles(e) {
    const files = [...(e.target.files ?? [])]; e.target.value = '';
    if (!files.length) return;
    let list = items; let msg = '';
    for (const f of files) {
      const room = MAX_IMAGES - list.filter((x) => !x.removed).length + (replaceKey ? 1 : 0);
      if (room <= 0) { msg = t.limit(MAX_IMAGES); break; }
      const r = await prepareImage(f);
      if (!r.ok) { msg = r.reason === 'size' ? t.tooBig : t.badType; continue; }
      const item = { key: nextKey(), url: r.url, blob: r.blob, type: r.type, width: r.width, height: r.height, alt_text: '' };
      if (replaceKey) {
        const old = list.find((x) => x.key === replaceKey);
        const at = list.indexOf(old);
        item.alt_text = old?.alt_text ?? '';
        list = old?.id ? [...list.slice(0, at), item, ...list.slice(at).map((x) => (x === old ? { ...x, removed: true } : x))]
          : list.map((x) => (x === old ? item : x));
        setReplaceKey(null);
      } else list = [...list, item];
    }
    setProblem(msg);
    onChange(list);
  }

  function remove(key) {
    onChange(items.flatMap((x) => (x.key !== key ? [x] : x.id ? [{ ...x, removed: true }] : [])));
  }
  const setAlt = (key) => (e) => onChange(items.map((x) => (x.key === key ? { ...x, alt_text: e.target.value } : x)));

  return (
    <div className={styles.imagesBlock}>
      <div className={styles.panelHead}>
        <span className={styles.fieldLabel}>{t.title}</span>
        <Button type="button" variant="secondary" icon={ImagePlus} onClick={() => pick()} disabled={full}>{t.add}</Button>
      </div>
      <p className={styles.muted}>{full ? t.limit(MAX_IMAGES) : t.hint}</p>
      <input ref={input} type="file" accept={ACCEPT} multiple={!replaceKey} hidden onChange={onFiles} data-testid="question-image-input" />
      {problem && <p className={styles.saveError} role="alert">{problem}</p>}
      {shown.length > 0 && (
        <ul className={styles.imageList}>
          {shown.map((x, i) => (
            <li key={x.key} className={styles.imageRow}>
              <div className={styles.imageThumb}><QuestionImages items={[x]} /></div>
              <div className={styles.imageFields}>
                <TextField label={t.altLabel(i + 1)} hint={t.altHint} value={x.alt_text} onChange={setAlt(x.key)} maxLength={500} />
                <div className={styles.imageActions}>
                  <Button type="button" variant="ghost" icon={RefreshCw} onClick={() => pick(x.key)}>{t.replace}</Button>
                  <Button type="button" variant="ghost" icon={Trash2} onClick={() => remove(x.key)}>{t.remove}</Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

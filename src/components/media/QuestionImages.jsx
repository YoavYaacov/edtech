import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { fetchAssignmentQuestionImages, fetchAssignmentSolutionImages, signImageUrls } from '../../features/questions/questionImagesApi';
import { questionImages as t } from '../../i18n/he';
import styles from './QuestionImages.module.css';

// Shows a question's images in their original proportions; a click (or Enter) opens a larger view in a native <dialog>.
// items: [{ path?, url?, alt_text, width, height }]. Items without a url are signed here.
export default function QuestionImages({ items, label }) {
  const [urls, setUrls] = useState({});
  const [open, setOpen] = useState(null);
  const ref = useRef(null);
  const key = (items ?? []).map((x) => x.url ?? x.path).join('|');

  useEffect(() => {
    let live = true;
    const paths = (items ?? []).filter((x) => !x.url && x.path).map((x) => x.path);
    if (!paths.length) return undefined;
    signImageUrls(paths).then(({ data }) => { if (live && data) setUrls(data); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open !== null && !d.open) d.showModal?.();
    if (open === null && d.open) d.close?.();
  }, [open]);

  if (!items?.length) return null;
  const list = items.map((x, i) => ({ ...x, src: x.url ?? urls[x.path] ?? null, label: x.alt_text?.trim() || t.noAlt(i + 1, items.length) }));
  const cur = open !== null ? list[open] : null;

  return (
    <>
      <ul className={styles.gallery} aria-label={(label ?? t.galleryLabel)(items.length)}>
        {list.map((x, i) => (
          <li key={x.path ?? x.url ?? i} className={styles.item}>
            <button type="button" className={styles.thumbBtn} onClick={() => setOpen(i)} aria-label={t.enlarge(x.label)} disabled={!x.src}>
              {x.src
                ? <img src={x.src} alt={x.label} width={x.width ?? undefined} height={x.height ?? undefined} className={styles.img} loading="lazy" decoding="async" />
                : <span className={styles.placeholder} style={x.width && x.height ? { aspectRatio: `${x.width} / ${x.height}` } : undefined}>{t.loading}</span>}
            </button>
          </li>
        ))}
      </ul>
      <dialog ref={ref} className={styles.dialog} aria-label={cur?.label ?? ''} onCancel={(e) => { e.preventDefault(); setOpen(null); }}
        onClick={(e) => { if (e.target === e.currentTarget) setOpen(null); }}>
        {cur && (
          <figure className={styles.figure}>
            <img src={cur.src} alt={cur.label} className={styles.big} />
            {cur.alt_text?.trim() && <figcaption className={styles.caption}>{cur.alt_text}</figcaption>}
          </figure>
        )}
        <button type="button" className={styles.close} onClick={() => setOpen(null)} aria-label={t.close} autoFocus><X size={20} aria-hidden="true" /></button>
      </dialog>
    </>
  );
}

// The published copy for one assignment question (student workspace, teacher review).
export function AssignmentQuestionImages({ aqId }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let live = true; setItems([]);
    if (aqId) fetchAssignmentQuestionImages(aqId).then(({ data }) => { if (live) setItems(data ?? []); });
    return () => { live = false; };
  }, [aqId]);
  return <QuestionImages items={items} />;
}

// The images inside a published solution (M19). Mount it only where the solution itself is shown: the server returns
// rows only once the solution is open to the reader, so nothing shows earlier anyway.
export function AssignmentSolutionImages({ aqId }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let live = true; setItems([]);
    if (aqId) fetchAssignmentSolutionImages(aqId).then(({ data }) => { if (live) setItems(data ?? []); });
    return () => { live = false; };
  }, [aqId]);
  return <QuestionImages items={items} label={t.solutionGalleryLabel} />;
}

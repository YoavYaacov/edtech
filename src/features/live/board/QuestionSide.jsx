import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import IconButton from '../../../components/ui/IconButton';
import Markdown from '../../../components/markdown/Markdown';
import { signImageUrls } from '../../questions/questionImagesApi';
import { liveBoard as t } from '../../../i18n/he';
import styles from './side.module.css';
import { textDir } from '../../../lib/textDir';

// The question shown beside the board or the code (M29): its title, text, parts and images, never a solution.
// The database copied only those when the teacher picked it (live_set_side). Images are read with short-lived links.
export default function QuestionSide({ side, onClose = null, actions = null }) {
  if (!side) return null;
  return (
    <aside className={styles.side} aria-label={t.side}>
      <header className={styles.head}>
        <h2 className={styles.title} dir={textDir(side.title)}>{side.title}</h2>
        {actions}
        {onClose && <IconButton icon={X} label={t.sideClose} onClick={onClose} />}
      </header>
      <div className={styles.body}><QuestionBody side={side} /></div>
    </aside>
  );
}

// the question's wording, parts and pictures (also the teacher's preview when choosing one)
export function QuestionBody({ side }) {
  const [urls, setUrls] = useState({});
  const paths = (side?.paths ?? []).filter((p) => typeof p === 'string');
  const key = paths.join('|');
  useEffect(() => {
    if (!paths.length) return undefined;
    let alive = true;
    signImageUrls(paths).then(({ data }) => { if (alive && data) setUrls(data); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!side) return null;
  const images = (list) => (list?.length ? (
    <div className={styles.images}>
      {list.map((im) => (urls[im.path]
        ? <img key={im.path} src={urls[im.path]} alt={im.alt || ''} width={im.w || undefined} height={im.h || undefined} loading="lazy" />
        : <span key={im.path} className={styles.wait} style={{ aspectRatio: im.w && im.h ? `${im.w} / ${im.h}` : '4 / 3' }} />))}
    </div>
  ) : null);
  return (
    <>
      {side.body ? <Markdown>{side.body}</Markdown> : null}
      {images(side.images)}
      {(side.parts ?? []).map((p, i) => (
        <section key={i} className={styles.part}>
          <h3 className={styles.partHead}>{t.part(p.label, i)}</h3>
          {p.body ? <Markdown>{p.body}</Markdown> : null}
          {images(p.images)}
        </section>
      ))}
    </>
  );
}

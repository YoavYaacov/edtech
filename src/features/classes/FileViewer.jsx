import { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import { LoadingState } from '../../components/ui/States';
import { loadPdfjs } from '../imports/pdfLoader';
import { kindOf, openClassFile, signedFileUrl } from './classFilesApi';
import { classEnv as t } from '../../i18n/he';
import styles from './fileViewer.module.css';

// A class file opens in a preview inside the app when it is a PDF (Yoav 28.12): on a phone the browser
// often has no PDF viewer of its own and only downloads the file. The pages are drawn with pdf.js, one under the other,
// to the width of the screen. The canvases are left-to-right: in a right-to-left page the canvas would draw every
// letter from its right edge, and the words of the PDF come out scattered. Other kinds (Word, PowerPoint, Excel, pictures) open in a new tab as before.
export function useFileViewer() {
  const [file, setFile] = useState(null);
  const open = (f) => {
    if (kindOf(f.mime_type) === 'pdf') setFile(f);
    else openClassFile(f.path);
  };
  return { open, node: file ? <FileViewer file={file} onClose={() => setFile(null)} /> : null };
}

export default function FileViewer({ file, onClose }) {
  const ref = useRef(null);
  const pagesRef = useRef(null);
  const [state, setState] = useState('loading'); // loading | ready | error
  const [doc, setDoc] = useState(null);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open && typeof d.showModal === 'function') d.showModal();
  }, []);

  // 1) fetch and open the PDF
  useEffect(() => {
    let cancelled = false; let opened = null;
    (async () => {
      try {
        const { data: url, error } = await signedFileUrl(file.path);
        if (error || !url) throw error ?? new Error('no url');
        const pdfjs = await loadPdfjs();
        opened = await pdfjs.getDocument({ url, isEvalSupported: false, standardFontDataUrl: '/pdfjs/standard_fonts/', useSystemFonts: false }).promise;
        if (cancelled) { opened.destroy?.(); return; }
        setDoc(opened); setState('ready');
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => { cancelled = true; opened?.destroy?.(); };
  }, [file.path]);

  // 2) once the page canvases are on screen, draw them one by one, to the width of the screen
  useEffect(() => {
    if (!doc) return undefined;
    let cancelled = false;
    (async () => {
      const width = Math.max(280, Math.min(900, pagesRef.current?.clientWidth ?? 600));
      const dpr = window.devicePixelRatio || 1;
      try {
        for (let n = 1; n <= doc.numPages && !cancelled; n += 1) {
          const page = await doc.getPage(n);
          const c = pagesRef.current?.querySelector(`canvas[data-page="${n}"]`);
          if (!c || cancelled) break;
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(3, (width / base.width) * dpr) });
          c.width = Math.floor(viewport.width); c.height = Math.floor(viewport.height);
          await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
        }
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => { cancelled = true; };
  }, [doc]);
  const count = doc?.numPages ?? 0;

  return (
    <dialog ref={ref} className={styles.viewer} aria-label={file.title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className={styles.head}>
        <h2 className={styles.title}>{file.title}</h2>
        <IconButton icon={ExternalLink} label={t.openFileNewTab} onClick={() => openClassFile(file.path)} />
        <button type="button" className={styles.closeX} onClick={onClose} aria-label={t.closePreview} title={t.closePreview}>
          <X size={22} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </div>
      <div ref={pagesRef} className={styles.pages}>
        {state === 'loading' && <LoadingState label={t.previewLoading} />}
        {state === 'error' && (
          <p className={styles.problem}>{t.previewFailed}{' '}
            <button type="button" className={styles.inlineLink} onClick={() => openClassFile(file.path)}>{t.openFileNewTab}</button>
          </p>
        )}
        {state === 'ready' && Array.from({ length: count }, (_, i) => (
          <canvas key={i} dir="ltr" data-page={i + 1} className={styles.page} role="img" aria-label={t.previewPage(i + 1, count)} />
        ))}
      </div>
    </dialog>
  );
}

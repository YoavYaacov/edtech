import { attachNativeInput, sinkInputMode, isTouchDevice } from './nativeInput';
import { attachPhoneInput } from './phoneInput';
import { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import '../mathUpright.css';
import { mathEditor as t } from '../../../i18n/he';
import { SHORTCUTS } from './shortcuts';
import { attachBackslashLayer, insertShortcut } from './backslashLayer';
import { hasEmptySlot, sanitizeLatex } from './mathLatex';
import styles from './MathPanel.module.css';

// R1B-3 — the visual formula editor of the shared Markdown field (MathLive, approved in the R1B spike).
// It edits ONE formula and hands plain LaTeX back; storage stays `$…$` / `$$…$$` inside the Markdown text.
// MathLive is loaded lazily the first time the panel opens, so pages that never open a formula do not pay for it.

let mathLivePromise = null;
export function loadMathLive() {
  if (!mathLivePromise) {
    mathLivePromise = import('mathlive').then((m) => {
      // fonts: KaTeX's own font-faces are already on the page (katex.min.css via <Markdown>), MathLive reuses the same family names
      m.MathfieldElement.fontsDirectory = null;
      m.MathfieldElement.soundsDirectory = null;
      return m;
    });
    mathLivePromise.catch(() => { mathLivePromise = null; });
  }
  return mathLivePromise;
}

// Palette buttons. `cmd:` = a MathLive command, otherwise an insert template (#? = empty slot, #0 = selection).
export const PALETTE = [
  { label: '▫/▫', title: 'שבר', frac: true }, { label: 'x²', title: 'חזקה', cmd: 'moveToSuperscript' }, { label: 'x₁', title: 'אינדקס', cmd: 'moveToSubscript' },
  { label: '√', title: 'שורש', tpl: '\\sqrt{#0}' }, { label: 'ⁿ√', title: 'שורש מסדר n', tpl: '\\sqrt[#?]{#0}' }, { label: '( )', title: 'סוגריים', tpl: '(#0)' },
  { label: '(ⁿₖ)', title: 'מקדם בינומי (\\bin)', tpl: '\\binom{#?}{#?}' }, null,
  { label: 'π', title: 'פאי', tpl: '\\pi' }, { label: '±', title: 'פלוס מינוס', tpl: '\\pm' }, { label: '×', title: 'כפל', tpl: '\\times' }, { label: '÷', title: 'חילוק', tpl: '\\div' },
  { label: '≠', title: 'שונה', tpl: '\\neq' }, { label: '<', title: 'קטן', tpl: '<' }, { label: '>', title: 'גדול', tpl: '>' }, { label: '≤', title: 'קטן או שווה', tpl: '\\leq' }, { label: '≥', title: 'גדול או שווה', tpl: '\\geq' }, { label: '∞', title: 'אינסוף', tpl: '\\infty' }, null,
  { label: 'sin', title: 'סינוס', tpl: '\\sin' }, { label: 'cos', title: 'קוסינוס', tpl: '\\cos' }, { label: 'tan', title: 'טנגנס', tpl: '\\tan' }, { label: 'log', title: 'לוגריתם', tpl: '\\log_{#?}' }, { label: 'ln', title: 'לוגריתם טבעי', tpl: '\\ln' }, null,
  { label: 'Σ', title: 'סכום', tpl: '\\sum_{#?}^{#?}' }, { label: '∫', title: 'אינטגרל', tpl: '\\int_{#?}^{#?}' }, { label: 'lim', title: 'גבול', tpl: '\\lim_{#?\\to #?}' }, { label: '|x|', title: 'ערך מוחלט', tpl: '\\left|#0\\right|' },
  { label: '∠', title: 'זווית', tpl: '\\angle' }, { label: '△', title: 'משולש', tpl: '\\triangle' }, { label: '°', title: 'מעלות', tpl: '^\\circ' },
];

// a phone has no arrow keys: these leave an index / fraction / root and move the caret
export const ARROWS = [{ label: '◀', title: 'שמאלה', cmd: 'moveToPreviousChar' }, { label: '▶', title: 'ימינה', cmd: 'moveToNextChar' }, null];

const renderKatex = (latex, displayMode = false) => katex.renderToString(latex, { throwOnError: true, strict: 'ignore', displayMode });

// insertLabel / noKind (optional): another surface (the live board) names its own button and has no inline/display choice.
export default function MathPanel({ initialLatex = '', initialDisplay = false, isEdit = false, onApply, onCancel, insertLabel = null, noKind = false }) {
  const mfRef = useRef(null);
  const popRef = useRef(null);
  const layerRef = useRef(null);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [display, setDisplay] = useState(initialDisplay);
  const [latex, setLatex] = useState(initialLatex);
  const apply = useRef(onApply); apply.current = onApply;
  const cancel = useRef(onCancel); cancel.current = onCancel;
  const displayRef = useRef(display); displayRef.current = display;
  const phoneRef = useRef(null);
  const [phone] = useState(() => isTouchDevice()); // a phone types through a hidden field (phoneInput.js); a computer through MathLive itself
  const debug = useMemo(() => new URLSearchParams(typeof location === 'undefined' ? '' : location.search).has('kbdebug'), []);
  const [trace, setTrace] = useState([]);
  const baseline = useRef(null); // what MathLive made of the loaded formula, to detect "opened but not changed"

  useEffect(() => {
    let alive = true;
    loadMathLive().then(() => { if (alive) setStatus('ready'); }).catch(() => { if (alive) setStatus('error'); });
    return () => { alive = false; };
  }, []);

  function currentLatex() {
    const mf = mfRef.current;
    return mf ? mf.getValue('latex') : '';
  }

  function confirm() {
    const raw = currentLatex();
    const out = sanitizeLatex(raw);
    if (!out.trim() || hasEmptySlot(raw)) return;
    try { renderKatex(out); } catch { return; }
    // Opened an existing formula and changed nothing: leave the stored text byte-for-byte as it was (MathLive may
    // normalise equivalent LaTeX, and that must never rewrite a saved question by itself).
    if (isEdit && baseline.current !== null && raw === baseline.current && displayRef.current === initialDisplay) { cancel.current(); return; }
    apply.current(out, displayRef.current);
  }

  useEffect(() => {
    if (status !== 'ready') return undefined;
    const mf = mfRef.current;
    if (!mf) return undefined;
    // desktop: the hidden sink takes the hardware keyboard. On a touch device the keyboard is chosen by the effect below.
    const nativeKeyboard = () => { if (!phone) mf.shadowRoot?.querySelector('.ML__keyboard-sink')?.setAttribute('inputmode', sinkInputMode()); };
    nativeKeyboard();
    mf.addEventListener('focusin', nativeKeyboard);
    const detachNative = attachNativeInput(mf, mf.shadowRoot?.querySelector('.ML__keyboard-sink'));
    mf.letterShapeStyle = 'upright'; // no italic in formulas (Yoav, 28.12): letters show upright while typing too; the LaTeX is unchanged
    mf.setValue(initialLatex);
    baseline.current = mf.getValue('latex');
    mf.smartFence = false; // each bracket is typed on its own; nothing is closed for you
    const sync = () => setLatex(mf.getValue('latex'));
    mf.addEventListener('input', sync);
    const layer = attachBackslashLayer(mf, popRef.current, { onChange: sync });
    layerRef.current = layer;
    const onKey = (e) => {
      if (layer.isOpen()) return;
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopImmediatePropagation(); confirm(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel.current(); }
    };
    // capture phase, so MathLive's own Escape ("switch to LaTeX mode") and Enter handling never run first
    mf.addEventListener('keydown', onKey, true);
    sync();
    let detachPhone = () => {};
    if (phone && phoneRef.current) { mf.dataset.phone = '1'; mf.mathVirtualKeyboardPolicy = 'manual'; detachPhone = attachPhoneInput(mf, phoneRef.current, { onChange: sync, log: debug ? (s) => setTrace((a) => [...a.slice(-39), s]) : null }); phoneRef.current.focus(); }
    else mf.focus();
    return () => { detachPhone(); mf.removeEventListener('focusin', nativeKeyboard); detachNative(); mf.removeEventListener('input', sync); mf.removeEventListener('keydown', onKey, true); layer.detach(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);


  const out = useMemo(() => sanitizeLatex(latex), [latex]);
  const view = useMemo(() => {
    if (!out.trim()) return { html: '', error: '', empty: true };
    try { return { html: renderKatex(out.replace(/\\placeholder(?:\[[^\]]*\])?\{\s*\}/g, '\\square'), display), error: '', empty: false }; } catch (e) { return { html: '', error: String(e.message ?? e), empty: false }; }
  }, [out, display]);
  const emptySlot = hasEmptySlot(latex);
  const canApply = status === 'ready' && !view.empty && !view.error && !emptySlot;

  function press(item) {
    const mf = mfRef.current;
    if (!mf) return;
    if (!phone) mf.focus();
    if (item.frac) mf.executeCommand(['insert', '\\frac{#@}{#?}', { selectionMode: 'placeholder' }]);
    else if (item.cmd) mf.executeCommand(item.cmd);
    else mf.executeCommand(['insert', item.tpl, { selectionMode: 'placeholder' }]);
    setLatex(mf.getValue('latex'));
  }

  return (
    <div className={styles.panel} role="group" aria-label={isEdit ? t.titleEdit : t.title}>
      <div className={styles.head}>
        <strong>{isEdit ? t.titleEdit : t.title}</strong>
        {!noKind && <div className={styles.kind} role="radiogroup" aria-label={t.title}>
          <label><input type="radio" name="mathkind" checked={!display} onChange={() => { setDisplay(false); setTimeout(() => (phone ? phoneRef.current : mfRef.current)?.focus(), 0); }} />{t.inline}</label>
          <label><input type="radio" name="mathkind" checked={display} onChange={() => { setDisplay(true); setTimeout(() => (phone ? phoneRef.current : mfRef.current)?.focus(), 0); }} />{t.display}</label>
        </div>}
      </div>

      {status === 'loading' && <p className={styles.muted}>{t.loading}</p>}
      {status === 'error' && <p className={styles.error} role="alert">{t.loadError}</p>}

      <div className={styles.fieldWrap} hidden={status !== 'ready'}>
        {status === 'ready' && <math-field ref={mfRef} className={`${styles.mf} ${phone ? styles.mfPhone : ''}`} aria-label={phone ? undefined : t.fieldLabel} aria-hidden={phone ? 'true' : undefined} dir="ltr" />}
        {status === 'ready' && phone && (
          <textarea ref={phoneRef} className={styles.phoneInput} rows={1} inputMode="text" dir="ltr" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
            aria-label={t.fieldLabel} />
        )}
        <div ref={popRef} className={styles.pop} hidden />
      </div>
      {debug && <pre dir="ltr" data-testid="kbdebug" style={{ fontSize: 11, maxHeight: 180, overflow: 'auto', background: '#111', color: '#9f9', padding: 6, whiteSpace: 'pre-wrap', userSelect: 'text' }}>{trace.join('\n') || 'kbdebug: type…'}</pre>}

      {status === 'ready' && (
        <>
          <div className={styles.palette} role="toolbar" aria-label={t.palette}>
            {(phone ? [...ARROWS, ...PALETTE] : PALETTE).map((it, i) => (it
              ? <button key={it.title + i} type="button" title={it.title} aria-label={it.title} onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.preventDefault()} onClick={() => press(it)}>{it.label}</button>
              : <span key={`s${i}`} className={styles.sep} />))}
          </div>
          <p className={styles.help}>{t.help}</p>
          {view.error && <p className={styles.error} role="alert">{t.invalid}{view.error}</p>}
          {emptySlot && <p className={styles.error} role="alert">{t.emptySlot}</p>}
          <details className={styles.ref}>
            <summary>{t.shortcutsTitle}</summary>
            <table>
              <thead><tr><th>{t.colTyped}</th><th>{t.colName}</th><th>{t.colView}</th></tr></thead>
              <tbody>
                {SHORTCUTS.map((s) => (
                  <tr key={s.key}>
                    <td dir="ltr"><button type="button" className={styles.keyBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => { const mf = mfRef.current; if (mf) { insertShortcut(mf, s); setLatex(mf.getValue('latex')); } }}>{`\\${s.key}`}</button></td>
                    <td>{s.name}</td>
                    <td dir="ltr" dangerouslySetInnerHTML={{ __html: (() => { try { return renderKatex(s.latex.replace(/#0|#\?/g, '\\square')); } catch { return '?'; } })() }} />
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}

      <div className={styles.actions}>
        <button type="button" className={styles.primary} disabled={!canApply} onClick={confirm}>{isEdit ? t.update : insertLabel ?? t.insert}</button>
        <button type="button" className={styles.secondary} onClick={() => cancel.current()}>{t.cancel}</button>
      </div>
    </div>
  );
}

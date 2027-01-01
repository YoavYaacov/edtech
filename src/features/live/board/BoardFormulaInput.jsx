import { useEffect, useRef, useState } from 'react';
import { ARROWS, PALETTE, loadMathLive } from '../../../components/markdown/math/MathPanel';
import { attachNativeInput, isTouchDevice, sinkInputMode } from '../../../components/markdown/math/nativeInput';
import { attachPhoneInput } from '../../../components/markdown/math/phoneInput';
import { attachBackslashLayer } from '../../../components/markdown/math/backslashLayer';
import mathStyles from '../../../components/markdown/math/MathPanel.module.css';
import { liveBoard as t } from '../../../i18n/he';
import styles from './board.module.css';

// A formula typed straight onto the board (Yoav, 31.12): the same MathLive field, "\" shortcuts and symbol buttons as the
// app's formula editor, but drawn in place, at the board's size and colour, inside a dashed box. Letters stay upright.
// onChange(latex) on every edit · onDone() on Enter / Escape (the board also finishes it on a click elsewhere).
export default function BoardFormulaInput({ initialLatex = '', fontSize, color, onChange, onDone }) {
  const mfRef = useRef(null);
  const popRef = useRef(null);
  const phoneRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [phone] = useState(() => isTouchDevice());
  const change = useRef(onChange); change.current = onChange;
  const done = useRef(onDone); done.current = onDone;

  useEffect(() => {
    let alive = true;
    loadMathLive().then(() => { if (alive) setReady(true); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!ready) return undefined;
    const mf = mfRef.current;
    if (!mf) return undefined;
    const sink = mf.shadowRoot?.querySelector('.ML__keyboard-sink');
    if (!phone) sink?.setAttribute('inputmode', sinkInputMode());
    const detachNative = attachNativeInput(mf, sink);
    mf.letterShapeStyle = 'upright';
    mf.smartFence = false;
    mf.mathVirtualKeyboardPolicy = 'manual';
    mf.setValue(initialLatex);
    let closed = false; // after Enter / Escape nothing more is reported: the box is already gone on the board
    const sync = () => { if (!closed) change.current?.(mf.getValue('latex')); };
    const finish = () => { if (closed) return; closed = true; done.current?.(); };
    mf.addEventListener('input', sync);
    const layer = attachBackslashLayer(mf, popRef.current, { onChange: sync });
    const onKey = (e) => {
      if (layer.isOpen()) return;
      if ((e.key === 'Enter' && !e.shiftKey && !e.isComposing) || e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finish(); }
    };
    mf.addEventListener('keydown', onKey, true);
    let detachPhone = () => {};
    const focusNow = () => { if (closed) return; if (phone && phoneRef.current) phoneRef.current.focus(); else mf.focus(); };
    if (phone && phoneRef.current) { mf.dataset.phone = '1'; detachPhone = attachPhoneInput(mf, phoneRef.current, { onChange: sync }); }
    focusNow();
    // the click that opened the box can still move the focus after it opens; take it back once the click is over
    const raf = requestAnimationFrame(focusNow);
    return () => { closed = true; cancelAnimationFrame(raf); detachPhone(); detachNative(); mf.removeEventListener('input', sync); mf.removeEventListener('keydown', onKey, true); layer.detach(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  function press(it) {
    const mf = mfRef.current;
    if (!mf) return;
    if (!phone) mf.focus();
    if (it.frac) mf.executeCommand(['insert', '\\frac{#@}{#?}', { selectionMode: 'placeholder' }]);
    else if (it.cmd) mf.executeCommand(it.cmd);
    else mf.executeCommand(['insert', it.tpl, { selectionMode: 'placeholder' }]);
    change.current?.(mf.getValue('latex'));
  }

  return (
    <div className={styles.formulaEdit}>
      {ready
        ? <math-field ref={mfRef} className={`${mathStyles.mf} ${styles.mfInline} ${phone ? mathStyles.mfPhone : ''}`} dir="ltr"
          aria-label={t.tools.formula} style={{ fontSize, color, '--caret-color': color }} />
        : <span className={styles.mfWait} style={{ fontSize }}>…</span>}
      {ready && phone && (
        <textarea ref={phoneRef} className={mathStyles.phoneInput} rows={1} inputMode="text" dir="ltr" autoComplete="off" autoCorrect="off"
          autoCapitalize="none" spellCheck={false} aria-label={t.tools.formula} />
      )}
      <div ref={popRef} className={mathStyles.pop} hidden />
      {ready && (
        <div className={styles.mathStrip} role="toolbar" aria-label={t.tools.formula} onMouseDown={(e) => e.preventDefault()}>
          {(phone ? [...ARROWS, ...PALETTE] : PALETTE).map((it, i) => (it
            ? <button key={it.title + i} type="button" title={it.title} aria-label={it.title} onPointerDown={(e) => e.preventDefault()} onClick={() => press(it)}>{it.label}</button>
            : <span key={`s${i}`} className={styles.stripSep} />))}
          <span className={styles.stripHint}>{t.formulaKeys}</span>
        </div>
      )}
    </div>
  );
}

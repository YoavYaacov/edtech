import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import SegmentedControl from './SegmentedControl';
import Button from './Button';
import { useDisplayPrefs } from '../../lib/useDisplayPrefs';
import { display as t } from '../../i18n/he';
import { CURRENT_BUILD } from '../../lib/appUpdate';
import styles from './DisplaySettings.module.css';

// Display & accessibility settings. A button for the app header + a native <dialog> (focus trap, Esc, backdrop).
// Changes apply immediately; nothing to confirm.
function Switch({ label, checked, onChange }) {
  return (
    <label className={styles.row}>
      <span>{label}</span>
      <input type="checkbox" role="switch" className={styles.switch} checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export default function DisplaySettings({ className = '' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const { prefs, update, reset } = useDisplayPrefs();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button type="button" className={`${styles.trigger} ${className}`} onClick={() => setOpen(true)}
        aria-label={t.open} title={t.open} aria-haspopup="dialog">
        <SlidersHorizontal size={20} aria-hidden="true" />
      </button>
      <dialog ref={ref} className={styles.dialog} aria-labelledby="display-title"
        onCancel={(e) => { e.preventDefault(); setOpen(false); }} onClose={() => setOpen(false)}
        onClick={(e) => { if (e.target === ref.current) setOpen(false); }}>
        <div className={styles.head}>
          <h2 id="display-title" className={styles.title}>{t.title}</h2>
          <button type="button" className={styles.close} onClick={() => setOpen(false)} aria-label={t.done}><X size={18} aria-hidden="true" /></button>
        </div>
        <div className={styles.group}>
          <span className={styles.label} id="theme-label">{t.theme}</span>
          <SegmentedControl label={t.theme} value={prefs.theme} onChange={(v) => update({ theme: v })}
            options={['device', 'light', 'dark'].map((v) => ({ value: v, label: t.themes[v] }))} />
        </div>
        <div className={styles.group}>
          <span className={styles.label}>{t.font}</span>
          <SegmentedControl label={t.font} value={prefs.font} onChange={(v) => update({ font: v })}
            options={[1, 2, 3, 4].map((v) => ({ value: v, label: t.fonts[v] }))} />
        </div>
        <div className={styles.switches}>
          <Switch label={t.contrast} checked={prefs.contrast} onChange={(v) => update({ contrast: v })} />
          <Switch label={t.soft} checked={prefs.soft} onChange={(v) => update({ soft: v })} />
          <Switch label={t.reading} checked={prefs.reading} onChange={(v) => update({ reading: v })} />
          <Switch label={t.motion} checked={prefs.motion} onChange={(v) => update({ motion: v })} />
        </div>
        <p className={styles.note}>{t.note}</p>
        {/* which version this screen runs, to check that a fix has arrived (the same id as /version.json) */}
        {CURRENT_BUILD && <p className={styles.build} dir="ltr">{t.version} {CURRENT_BUILD.slice(0, 7)}</p>}
        <div className={styles.actions}>
          <Button variant="ghost" onClick={reset}>{t.reset}</Button>
          <Button onClick={() => setOpen(false)}>{t.done}</Button>
        </div>
      </dialog>
    </>
  );
}

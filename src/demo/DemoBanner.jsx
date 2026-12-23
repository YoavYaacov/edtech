import { useLayoutEffect, useRef } from 'react';
import { demoPersona, exitDemo, isDemoActive, switchDemoPersona } from './demoMode';
import { demo as t } from '../i18n/he';
import styles from './demo.module.css';

// A permanent, unmistakable marker. Renders nothing outside demo mode.
export default function DemoBanner() {
  if (!isDemoActive()) return null;
  return <Banner />;
}

// The banner is sticky at the top, so anything else that sticks to the top of the
// viewport (the desktop sidebar, the phone top bar) would slide under it, and the
// full-height sidebar would lose its bottom row ("יציאה") below the fold.
// Publishing the banner's height as --demo-bar-h lets those offset themselves;
// outside demo mode the variable is unset and they fall back to 0.
function Banner() {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el) return undefined;
    const publish = () => root.style.setProperty('--demo-bar-h', `${el.offsetHeight}px`);
    publish();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(publish) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); root.style.removeProperty('--demo-bar-h'); };
  }, []);
  return (
    <div ref={ref} className={styles.banner} role="status" data-obstruct="top" data-vt-part="demo">
      <strong>{t.label}</strong>
      <span className={styles.note}>{t.note}</span>
      <button type="button" className={styles.exit} onClick={switchDemoPersona}>{demoPersona() === 'student' ? t.asTeacher : t.asStudent}</button>
      <button type="button" className={styles.exit} onClick={exitDemo}>{t.exit}</button>
    </div>
  );
}

import { demoPersona, exitDemo, isDemoActive, switchDemoPersona } from './demoMode';
import { demo as t } from '../i18n/he';
import styles from './demo.module.css';

// A permanent, unmistakable marker. Renders nothing outside demo mode.
export default function DemoBanner() {
  if (!isDemoActive()) return null;
  return (
    <div className={styles.banner} role="status">
      <strong>{t.label}</strong>
      <span className={styles.note}>{t.note}</span>
      <button type="button" className={styles.exit} onClick={switchDemoPersona}>{demoPersona() === 'student' ? t.asTeacher : t.asStudent}</button>
      <button type="button" className={styles.exit} onClick={exitDemo}>{t.exit}</button>
    </div>
  );
}

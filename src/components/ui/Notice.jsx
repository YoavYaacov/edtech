import { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import styles from './Notice.module.css';

// In-context message. One look for every inline message in the app:
//   tone: 'info' | 'success' | 'warning' | 'error'.  Errors/warnings use role="alert" (announced immediately),
//   others role="status". Short success feedback that can disappear belongs in showToast() instead.
const FADE_MS = 200;
const icons = { info: Info, success: CheckCircle2, warning: AlertTriangle, error: AlertCircle };

export default function Notice({ tone = 'info', children, action, className = '', autoHideMs, ...rest }) {
  const Icon = icons[tone] ?? Info;
  const [phase, setPhase] = useState('shown'); // shown -> leaving (fades out) -> gone
  // short success feedback fades away on its own (autoHideMs); errors/warnings never do
  useEffect(() => {
    setPhase('shown');
    if (!autoHideMs || tone === 'error' || tone === 'warning') return undefined;
    const fade = setTimeout(() => setPhase('leaving'), Math.max(0, autoHideMs - FADE_MS));
    const gone = setTimeout(() => setPhase('gone'), autoHideMs);
    return () => { clearTimeout(fade); clearTimeout(gone); };
  }, [autoHideMs, tone, children]);
  if (phase === 'gone') return null;
  // it rises in when it appears, and fades out (instead of vanishing) when it hides itself
  return (
    <div className={`${styles.notice} ${phase === 'leaving' ? 'motion-fade-out' : 'motion-pop-in'} ${className}`} data-tone={tone} role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'} {...rest}>
      <Icon size={18} aria-hidden="true" className={styles.icon} />
      <div className={styles.body}>{children}</div>
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}

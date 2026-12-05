import { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import styles from './Notice.module.css';

// In-context message. One look for every inline message in the app:
//   tone: 'info' | 'success' | 'warning' | 'error'.  Errors/warnings use role="alert" (announced immediately),
//   others role="status". Short success feedback that can disappear belongs in showToast() instead.
const icons = { info: Info, success: CheckCircle2, warning: AlertTriangle, error: AlertCircle };

export default function Notice({ tone = 'info', children, action, className = '', autoHideMs, ...rest }) {
  const Icon = icons[tone] ?? Info;
  const [hidden, setHidden] = useState(false);
  // short success feedback fades away on its own (autoHideMs); errors/warnings never do
  useEffect(() => {
    setHidden(false);
    if (!autoHideMs || tone === 'error' || tone === 'warning') return undefined;
    const id = setTimeout(() => setHidden(true), autoHideMs);
    return () => clearTimeout(id);
  }, [autoHideMs, tone, children]);
  if (hidden) return null;
  return (
    <div className={`${styles.notice} ${className}`} data-tone={tone} role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'} {...rest}>
      <Icon size={18} aria-hidden="true" className={styles.icon} />
      <div className={styles.body}>{children}</div>
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}

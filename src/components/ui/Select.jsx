import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import styles from './Select.module.css';

// The one dropdown of the system (teacher and student sides): the label sits ON the frame, with a thin, quiet chevron.
// Native <select> underneath, so keyboard, mobile pickers and screen readers keep working.
//  options: [{ value, label, disabled }]  — or pass <option> children.
//  compact: no visible label (it becomes aria-label); a small control for rows, lists and toolbars.
export default function Select({ label, options, children, placeholder, hint, compact = false, className = '', 'aria-label': ariaLabel, ...props }) {
  const id = useId();
  const visibleLabel = label && !compact;
  return (
    <div className={`${styles.field} ${compact ? styles.compact : ''} ${className}`}>
      <div className={styles.frame}>
        {visibleLabel && <label htmlFor={id} className={styles.label}>{label}</label>}
        <select id={id} className={styles.select} aria-label={visibleLabel ? undefined : (ariaLabel ?? label)} {...props}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {children ?? options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
        </select>
        <ChevronDown className={styles.chev} size={16} strokeWidth={1.5} aria-hidden="true" />
      </div>
      {hint && <p className={styles.hint}>{hint}</p>}
    </div>
  );
}

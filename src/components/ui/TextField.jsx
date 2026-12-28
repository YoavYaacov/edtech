import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTooltip } from './Tooltip';
import { common } from '../../i18n/he';
import styles from './TextField.module.css';

export default function TextField({ label, error, dir, hint, className, ...inputProps }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  // Password fields get a small eye that shows what was typed (and hides it again). Nothing else changes.
  const isPassword = inputProps.type === 'password';
  const [reveal, setReveal] = useState(false);
  return (
    <div className={`${styles.field} ${className ?? ''}`}>
      <div className={`${styles.frame} ${isPassword ? styles.withToggle : ''}`}>
      <label htmlFor={id} className={styles.label}>{label}</label>
      <input
        id={id}
        dir={dir}
        className={`${styles.input} ${error ? styles.invalid : ''}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
        {...inputProps}
        type={isPassword && reveal ? 'text' : inputProps.type}
      />
      {isPassword && <RevealToggle shown={reveal} controls={id} onToggle={() => setReveal((v) => !v)} />}
      </div>
      {hint && <p id={hintId} className={styles.hint}>{hint}</p>}
      {error && <p id={errorId} className={styles.error} role="alert">{error}</p>}
    </div>
  );
}

function RevealToggle({ shown, controls, onToggle }) {
  const label = shown ? common.hidePassword : common.showPassword;
  const tip = useTooltip(label, { rest: { onClick: onToggle } });
  const Icon = shown ? EyeOff : Eye;
  return (
    <button type="button" className={styles.toggle} aria-label={label} aria-pressed={shown} aria-controls={controls}
      {...tip.triggerProps}>
      <Icon size={18} aria-hidden="true" />
      {tip.node}
    </button>
  );
}

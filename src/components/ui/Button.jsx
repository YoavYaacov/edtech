import { Link } from 'react-router-dom';
import styles from './Button.module.css';

// variant: primary | secondary | ghost | outline | danger | dangerGhost.  `to` renders a router link styled as a button.
export default function Button({
  variant = 'primary',
  type = 'button',
  loading = false,
  disabled,
  icon: Icon,
  children,
  className = '',
  to,
  ...rest
}) {
  if (to && !disabled) {
    return (
      <Link to={to} className={`${styles.button} ${styles[variant]} ${className}`} {...rest}>
        {Icon && <Icon size={18} aria-hidden="true" />}
        <span>{children}</span>
      </Link>
    );
  }
  return (
    <button
      type={type}
      className={`${styles.button} ${styles[variant]} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className={styles.spinner} aria-hidden="true" /> : Icon && <Icon size={18} aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
}

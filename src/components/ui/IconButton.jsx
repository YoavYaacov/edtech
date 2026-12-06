import { Link } from 'react-router-dom';
import styles from './IconButton.module.css';

// Icon-first action (docs/ux/UX_DECISIONS §1.11). `label` is required: it is the accessible name AND the tooltip,
// shown on hover and on keyboard/tap focus (never hover-only). The hit area is at least 44×44.
//   variant: ghost (default, quiet secondary action) | secondary | primary | danger
//   to: renders a router link
export default function IconButton({ icon: Icon, label, variant = 'ghost', to, type = 'button', className = '', disabled, loading, ...rest }) {
  if (!label) throw new Error('IconButton requires a label');
  const cls = `${styles.btn} ${styles[variant]} ${className}`;
  const inner = (
    <>
      {loading ? <span className={styles.spinner} aria-hidden="true" /> : <Icon size={20} aria-hidden="true" />}
      <span className={styles.tip} aria-hidden="true">{label}</span>
    </>
  );
  if (to && !disabled) return <Link to={to} className={cls} aria-label={label} {...rest}>{inner}</Link>;
  return (
    <button type={type} className={cls} aria-label={label} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>{inner}</button>
  );
}

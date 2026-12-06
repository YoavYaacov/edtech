import { Link } from 'react-router-dom';
import { useTooltip } from './Tooltip';
import styles from './IconButton.module.css';

// Icon-first action (docs/ux/UX_DECISIONS §1.11). `label` is required: it is the accessible name AND the tooltip,
// shown (in a portal, never clipped by overflow) on hover, keyboard focus and touch long-press (never hover-only). The hit area is at least 44×44.
//   variant: ghost (default, quiet secondary action) | secondary | primary | danger
//   to: renders a router link
export default function IconButton({ icon: Icon, label, variant = 'ghost', to, type = 'button', className = '', disabled, loading, ...rest }) {
  if (!label) throw new Error('IconButton requires a label');
  const cls = `${styles.btn} ${styles[variant]} ${className}`;
  const tip = useTooltip(label, { disabled: disabled || loading, rest });
  const inner = (
    <>
      {loading ? <span className={styles.spinner} aria-hidden="true" /> : <Icon size={20} aria-hidden="true" />}
      {tip.node}
    </>
  );
  if (to && !disabled) return <Link to={to} className={cls} aria-label={label} {...rest} {...tip.triggerProps}>{inner}</Link>;
  return (
    <button type={type} className={cls} aria-label={label} disabled={disabled || loading} aria-busy={loading || undefined} {...rest} {...tip.triggerProps}>{inner}</button>
  );
}

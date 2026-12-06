import { useEffect, useId, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import IconButton from './IconButton';
import styles from './ActionMenu.module.css';

// "More actions" for rare/administrative actions (docs/ux/UX_DECISIONS §1.11).
// items: [{ label, icon, onSelect, danger?, disabled? }]. Sensitive items keep their own confirmation dialogs.
export default function ActionMenu({ items, label }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { setOpen(false); root.current?.querySelector('button[aria-haspopup]')?.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const els = [...root.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
        if (!els.length) return;
        e.preventDefault();
        const i = els.indexOf(document.activeElement);
        els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length].focus();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    root.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className={styles.root} ref={root}>
      <IconButton icon={MoreHorizontal} label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)} />
      {open && (
        <ul id={id} role="menu" className={`${styles.menu} motion-pop-in`} aria-label={label}>
          {items.map(({ label: l, icon: Icon, onSelect, danger, disabled }) => (
            <li key={l} role="none">
              <button type="button" role="menuitem" disabled={disabled} className={`${styles.item} ${danger ? styles.danger : ''}`}
                onClick={() => { setOpen(false); onSelect(); }}>
                {Icon && <Icon size={18} aria-hidden="true" />}<span>{l}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

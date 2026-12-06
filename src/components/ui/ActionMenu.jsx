import { useEffect, useId, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import IconButton from './IconButton';
import styles from './ActionMenu.module.css';

// "More actions" for rare/administrative actions (docs/ux/UX_DECISIONS §1.11).
// items: [{ label, icon, onSelect, danger?, disabled? }]. Sensitive items keep their own confirmation dialogs.
export default function ActionMenu({ items, label }) {
  const [open, setOpen] = useState(false);
  // closing keeps the list mounted for one short fade; while it fades it is hidden from assistive tech and cannot take focus
  const [leaving, setLeaving] = useState(false);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) { wasOpen.current = true; setLeaving(false); return undefined; }
    if (!wasOpen.current) return undefined;
    wasOpen.current = false; setLeaving(true);
    const timer = setTimeout(() => setLeaving(false), 150);
    return () => clearTimeout(timer);
  }, [open]);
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
      {(open || leaving) && (
        <ul id={open ? id : undefined} role="menu" className={`${styles.menu} ${open ? 'motion-pop-in' : 'motion-pop-out'}`} aria-label={label}
          aria-hidden={open ? undefined : 'true'} inert={open ? undefined : ''}>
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

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, MoreHorizontal } from 'lucide-react';
import IconButton from './IconButton';
import styles from './ActionMenu.module.css';

// "More actions" for rare/administrative actions (docs/ux/UX_DECISIONS §1.11).
// items: [{ label, icon, onSelect, danger?, disabled?, checked? }]. Sensitive items keep their own confirmation dialogs.
// `icon` replaces the default "more" trigger (e.g. a choice menu whose icon shows the current value);
// items with `checked` (true/false) are a single-choice list (menuitemradio).
export default function ActionMenu({ items, label, icon = MoreHorizontal }) {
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
  const list = useRef(null);
  const id = useId();

  // The list stays on screen: near the side of the screen (or of a scrolling box such as a chat) it moves sideways,
  // and near the bottom it opens upward when there is more room above. Measured once each time it opens.
  const [place, setPlace] = useState({ dx: 0, up: false });
  useLayoutEffect(() => {
    if (!open) return;
    const el = list.current; const trig = root.current; if (!el || !trig) return;
    const r = el.getBoundingClientRect(); const t = trig.getBoundingClientRect();
    if (!r.width && !r.height) { setPlace({ dx: 0, up: false }); return; } // not laid out (tests)
    const b = visibleBox(trig); const pad = 8;
    const dx = r.left < b.left + pad ? b.left + pad - r.left : r.right > b.right - pad ? b.right - pad - r.right : 0;
    const below = b.bottom - t.bottom; const above = t.top - b.top;
    const up = r.bottom > b.bottom - pad && above > below;
    setPlace({ dx: Math.round(dx), up });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { setOpen(false); root.current?.querySelector('button[aria-haspopup]')?.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const els = [...root.current.querySelectorAll('[role^="menuitem"]:not(:disabled)')];
        if (!els.length) return;
        e.preventDefault();
        const i = els.indexOf(document.activeElement);
        els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length].focus();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    root.current?.querySelector('[role^="menuitem"]:not(:disabled)')?.focus();
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className={styles.root} ref={root}>
      <IconButton icon={icon} label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)} />
      {(open || leaving) && (
        <ul ref={list} id={open ? id : undefined} role="menu" aria-label={label}
          className={`${styles.menu} ${place.up ? styles.up : ''} ${open ? 'motion-pop-in' : 'motion-pop-out'}`}
          style={place.dx ? { translate: `${place.dx}px 0` } : undefined}
          aria-hidden={open ? undefined : 'true'} inert={open ? undefined : ''}>
          {items.map(({ label: l, icon: Icon, onSelect, danger, disabled, checked }) => (
            <li key={l} role="none">
              <button type="button" role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked}
                disabled={disabled} className={`${styles.item} ${danger ? styles.danger : ''}`}
                onClick={() => { setOpen(false); onSelect(); }}>
                {Icon && <Icon size={18} aria-hidden="true" />}<span>{l}</span>
                {checked && <Check size={16} aria-hidden="true" className={styles.check} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The part of the screen where the menu can be seen: the window, cut down by every scrolling or clipping box around it.
function visibleBox(el) {
  const box = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (/(auto|scroll|hidden|clip)/.test(`${cs.overflowX} ${cs.overflowY}`)) {
      const r = n.getBoundingClientRect();
      box.left = Math.max(box.left, r.left); box.top = Math.max(box.top, r.top);
      box.right = Math.min(box.right, r.right); box.bottom = Math.min(box.bottom, r.bottom);
    }
  }
  return box;
}

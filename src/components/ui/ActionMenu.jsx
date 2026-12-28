import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, MoreHorizontal } from 'lucide-react';
import IconButton from './IconButton';
import styles from './ActionMenu.module.css';

// "More actions" for rare/administrative actions (docs/ux/UX_DECISIONS §1.11).
// items: [{ label, icon, onSelect, danger?, disabled?, checked? }]. Sensitive items keep their own confirmation dialogs.
// `icon` replaces the default "more" trigger (e.g. a choice menu whose icon shows the current value);
// items with `checked` (true/false) are a single-choice list (menuitemradio).
// `trigger` (optional) renders a custom trigger: trigger({ 'aria-haspopup', 'aria-expanded', 'aria-controls', onClick })
// must return a <button> that spreads those props. `heading` (optional) is a quiet caption at the top of the list.
export default function ActionMenu({ items, label, icon = MoreHorizontal, trigger, heading }) {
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

  // The list is rendered in a PORTAL (document.body, or the open modal <dialog> that holds the trigger) with fixed
  // coordinates, so a card or list with `overflow: hidden` can never clip it. It opens under the trigger, aligned to
  // its inline end; it is kept inside the screen (moves sideways, opens upward when there is more room above) and
  // follows the trigger while the page scrolls. If the trigger scrolls out of sight, the menu closes.
  const [place, setPlace] = useState(null); // { left, top } once measured
  const [host, setHost] = useState(null);
  const measure = useCallback(() => {
    const el = list.current; const trig = root.current; if (!el || !trig) return;
    const t = trig.getBoundingClientRect();
    const w = el.offsetWidth; const h = el.offsetHeight;
    if (!w && !h) { setPlace(null); return; } // not laid out (tests)
    const vw = window.innerWidth; const vh = window.innerHeight; const pad = 8; const gap = 4;
    if (t.bottom < 0 || t.top > vh) { setOpen(false); return; }
    const rtl = getComputedStyle(trig).direction === 'rtl';
    let left = rtl ? t.left : t.right - w;
    left = Math.min(Math.max(left, pad), Math.max(pad, vw - w - pad));
    const below = vh - t.bottom; const above = t.top;
    const up = t.bottom + gap + h > vh - pad && above > below;
    const top = up ? Math.max(pad, t.top - gap - h) : t.bottom + gap;
    setPlace({ left: Math.round(left), top: Math.round(top), up });
  }, []);
  useLayoutEffect(() => { if (open) measure(); }, [open, measure]);
  useEffect(() => {
    if (!open) return undefined;
    let raf = 0;
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };
    window.addEventListener('scroll', on, true); window.addEventListener('resize', on);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('scroll', on, true); window.removeEventListener('resize', on); };
  }, [open, measure]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (!root.current?.contains(e.target) && !list.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { setOpen(false); root.current?.querySelector('button[aria-haspopup]')?.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const els = [...(list.current?.querySelectorAll('[role^="menuitem"]:not(:disabled)') ?? [])];
        if (!els.length) return;
        e.preventDefault();
        const i = els.indexOf(document.activeElement);
        els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length].focus();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    list.current?.querySelector('[role^="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className={styles.root} ref={root}>
      {(() => {
        const props = { 'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-controls': open ? id : undefined,
          onClick: () => { setHost(root.current?.closest('dialog[open]') ?? document.body); setOpen((o) => !o); } };
        return trigger ? trigger(props) : <IconButton icon={icon} label={label} {...props} />;
      })()}
      {(open || leaving) && host && createPortal(
        <ul ref={list} id={open ? id : undefined} role="menu" aria-label={label}
          className={`${styles.menu} ${place?.up ? styles.up : ''} ${open ? 'motion-pop-in' : 'motion-pop-out'}`}
          style={place ? { left: place.left, top: place.top } : undefined}
          aria-hidden={open ? undefined : 'true'} inert={open ? undefined : ''}>
          {heading && <li role="presentation" className={styles.heading}>{heading}</li>}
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
        </ul>,
        host,
      )}
    </div>
  );
}

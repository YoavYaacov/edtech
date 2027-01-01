import { useEffect, useMemo, useRef, useState } from 'react';
import { Hand, PenLine, Search, Undo2, X } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import { liveControl as t } from '../../i18n/he';
import styles from './live.module.css';

// Who writes the code (M32, Yoav 1.1): one student at a time, from their own screen. The teacher gives the writing to a
// student who raised a hand or to anyone on the class list, and takes it back at any moment. A private lesson (one
// student) has no list: the button gives or takes back at once.
//   control: { u, name, since, hands: [{u, name, at}], roster: [{u, name}] } as live_state gives it to the teacher
export function ControlButton({ control, busy, onGive, onTakeBack, onLower }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const hands = control?.hands ?? [];
  const roster = control?.roster ?? [];
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!control) return null;
  const single = roster.length === 1;
  const label = single
    ? (control.u ? t.takeBack : t.giveOne(roster[0].name || t.student))
    : hands.length ? t.buttonHands(hands.length) : t.button;
  const click = () => {
    if (!single) { setOpen((o) => !o); return; }
    if (control.u) onTakeBack(); else onGive(roster[0].u);
  };
  return (
    <span className={styles.ctlWrap} ref={box}>
      <IconButton icon={control.u && single ? Undo2 : Hand} label={label} aria-pressed={Boolean(control.u)} aria-expanded={single ? undefined : open}
        onClick={click} loading={busy} data-testid="live-control" />
      {hands.length > 0 && <span className={styles.ctlBadge} aria-hidden="true">{hands.length}</span>}
      {open && !single && (
        <ControlPanel control={control} onGive={(u) => { setOpen(false); onGive(u); }} onTakeBack={() => { setOpen(false); onTakeBack(); }} onLower={onLower} />
      )}
    </span>
  );
}

function ControlPanel({ control, onGive, onTakeBack, onLower }) {
  const [q, setQ] = useState('');
  const hands = control.hands ?? [];
  const handIds = new Set(hands.map((h) => h.u));
  const rest = useMemo(() => {
    const s = q.trim();
    return (control.roster ?? []).filter((r) => r.u !== control.u && !handIds.has(r.u) && (!s || (r.name ?? '').includes(s)));
  }, [control, q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={styles.ctlPanel} role="dialog" aria-label={t.title}>
      <div className={styles.ctlHead}>{t.title}</div>
      {control.u && (
        <div className={styles.ctlNow}>
          <PenLine size={16} aria-hidden="true" />
          <span className={styles.ctlName}>{control.name || t.student}</span>
          <button type="button" className={styles.ctlBack} onClick={onTakeBack}><Undo2 size={16} aria-hidden="true" />{t.takeBack}</button>
        </div>
      )}
      {hands.length > 0 && (
        <>
          <div className={styles.ctlSection}><Hand size={14} aria-hidden="true" />{t.asked}</div>
          <ul className={styles.ctlList}>
            {hands.map((h) => (
              <li key={h.u} className={styles.ctlRow} data-hand="">
                <button type="button" className={styles.ctlPick} onClick={() => onGive(h.u)} title={t.give}>
                  <Hand size={16} aria-hidden="true" className={styles.ctlHandIcon} /><span className={styles.ctlName}>{h.name || t.student}</span>
                </button>
                <IconButton icon={X} label={t.lower} onClick={() => onLower(h.u)} />
              </li>
            ))}
          </ul>
        </>
      )}
      <div className={styles.ctlSection}>{t.all}</div>
      {(control.roster ?? []).length > 10 && (
        <label className={styles.ctlSearch}>
          <Search size={15} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} aria-label={t.search} />
        </label>
      )}
      {!(control.roster ?? []).length ? <p className={styles.quiet}>{t.none}</p> : (
        <ul className={styles.ctlList}>
          {rest.map((r) => (
            <li key={r.u} className={styles.ctlRow}>
              <button type="button" className={styles.ctlPick} onClick={() => onGive(r.u)} title={t.give}>
                <PenLine size={15} aria-hidden="true" className={styles.ctlPenIcon} /><span className={styles.ctlName}>{r.name || t.student}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// the line above the code while a student writes it
export function WriterBar({ name, onTakeBack = null, mine = false, onGiveBack = null }) {
  return (
    <div className={styles.writerBar} data-mine={mine || undefined} role="status">
      <PenLine size={16} aria-hidden="true" />
      <span className={styles.writerText}>{mine ? t.youWrite : t.writer(name || t.student)}</span>
      {onTakeBack && <button type="button" className={styles.ctlBack} onClick={onTakeBack}><Undo2 size={16} aria-hidden="true" />{t.takeBack}</button>}
      {onGiveBack && <button type="button" className={styles.ctlBack} onClick={onGiveBack}><Undo2 size={16} aria-hidden="true" />{t.giveBack}</button>}
    </div>
  );
}

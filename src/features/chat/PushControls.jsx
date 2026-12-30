import { useEffect, useState, useSyncExternalStore } from 'react';
import { BellOff, BellRing, Smartphone, X } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import Button from '../../components/ui/Button';
import { showToast } from '../../components/ui/Toast';
import { chatPush as t } from '../../i18n/he';
import { disablePush, enablePush, pushState } from '../../lib/push';
import styles from './chat.module.css';

// Phone notifications in the chat (M23): a bell in the chat's header turns them on and off on this device, and a quiet
// one-line invitation at the top of the conversations list offers them once (until turned on or dismissed).
// One shared state for the bell and the invitation.
let state = null; // null = not read yet | 'on' | 'off' | 'blocked' | 'install' | 'unsupported'
let busy = false;
let version = 0;
const subs = new Set();
const changed = () => { version += 1; subs.forEach((f) => f()); };
const set = (s) => { state = s; changed(); };
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
let reading = null;
function read() {
  if (!reading) reading = pushState().then(set, () => set('unsupported')).finally(() => { reading = null; });
  return reading;
}
export function usePushState() {
  useSyncExternalStore(subscribe, () => version, () => 0);
  useEffect(() => { read(); }, []);
  return state;
}

async function toggle() {
  if (busy) return;
  const before = state;
  if (before === 'install') { showToast(t.installHint, { durationMs: 9000 }); return; }
  if (before === 'blocked') { showToast(t.blockedHint, { kind: 'error' }); return; }
  busy = true; changed();
  try {
    const next = before === 'on' ? await disablePush() : await enablePush();
    set(next);
    if (next === 'on') showToast(t.turnedOn);
    else if (before === 'on') showToast(t.turnedOff);
    else if (next === 'blocked') showToast(t.blockedHint, { kind: 'error' });
    else if (next === 'install') showToast(t.installHint, { durationMs: 9000 });
  } catch {
    showToast(t.failed, { kind: 'error' });
    read();
  } finally { busy = false; changed(); }
}

export function PushBell() {
  const s = usePushState();
  if (s === null || s === 'unsupported') return null;
  const label = s === 'on' ? t.bellOn : s === 'blocked' ? t.bellBlocked : s === 'install' ? t.bellInstall : t.bellOff;
  return <IconButton icon={s === 'on' ? BellRing : BellOff} label={label} onClick={toggle} loading={busy}
    className={`${styles.pushBell} ${s === 'on' ? styles.pushBellOn : ''}`} data-push={s} />;
}

const DISMISS_KEY = 'hevanti.push.invite.dismissed';
export function PushInvite() {
  const s = usePushState();
  const [dismissed, setDismissed] = useState(() => { try { return window.localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } });
  if (dismissed || (s !== 'off' && s !== 'install')) return null;
  const close = () => { setDismissed(true); try { window.localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ } };
  return (
    <div className={`hued ${styles.pushInvite}`} style={{ '--h': 262 }} role="note">
      {s === 'install' ? <Smartphone size={18} aria-hidden="true" /> : <BellRing size={18} aria-hidden="true" />}
      <span className={styles.pushInviteText}>{s === 'install' ? t.inviteInstall : t.invite}</span>
      {s === 'off' && <Button variant="secondary" className={styles.pushInviteOn} onClick={toggle}>{t.turnOn}</Button>}
      <IconButton icon={X} label={t.dismiss} onClick={close} className={styles.pushInviteClose} />
    </div>
  );
}

import { useEffect, useState, useSyncExternalStore } from 'react';
import { BellOff, BellRing } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import { showToast } from '../../components/ui/Toast';
import { chatPush as t } from '../../i18n/he';
import { disablePush, enablePush, pushState } from '../../lib/push';
import { fetchNotifyState, setNotifyMuted } from './chatApi';
import styles from './chat.module.css';

// Phone notifications in the chat (M23, M26). Yoav 30.12.2026: on by default, no banners or text, just bells with a
// tooltip. The phone itself must allow notifications once, from a tap: the bell in the chat's header does that (and
// rings softly until then). A phone that already allows them is subscribed by itself on every start (syncPush). Once
// on, every chat notifies. A class chat can be muted with the bell in its header (GroupMuteBell); a personal chat
// with the teacher cannot.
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

async function toggleDevice() {
  if (busy) return;
  const before = state;
  if (before === 'install') { showToast(t.installHint, { durationMs: 9000 }); return; }
  if (before === 'blocked') { showToast(t.blockedHint, { kind: 'error' }); return; }
  busy = true; changed();
  try {
    const next = before === 'on' ? await disablePush() : await enablePush();
    set(next);
    if (next === 'blocked') showToast(t.blockedHint, { kind: 'error' });
    else if (next === 'install') showToast(t.installHint, { durationMs: 9000 });
  } catch {
    showToast(t.failed, { kind: 'error' });
    read();
  } finally { busy = false; changed(); }
}

// In the chat's header (the conversations list): one bell for this phone. Not allowed yet: it rings softly now and then
// (no words, Yoav 30.12.2026) and a tap asks the phone. On: a tap turns this phone off. The tooltip says what it does.
export function PushBell() {
  const s = usePushState();
  if (s === null || s === 'unsupported') return null;
  const label = s === 'on' ? t.bellOn : s === 'blocked' ? t.bellBlocked : s === 'install' ? t.bellInstall : t.bellOff;
  const cls = s === 'on' ? styles.pushBellOn : s === 'off' || s === 'install' ? styles.pushBellAsk : styles.pushBellMuted;
  // a new key per state plays that state's animation once: ringing when it turns on, dipping when it turns off
  return <IconButton key={s} icon={s === 'on' ? BellRing : BellOff} label={label} onClick={toggleDevice} loading={busy}
    className={`${styles.pushBell} ${cls}`} data-push={s} />;
}

// In a class chat's header: mute or unmute this group's phone notifications, for me only.
export function GroupMuteBell({ threadId }) {
  const [muted, setMuted] = useState(null); // null = not read yet (no bell) | true | false
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => fetchNotifyState(threadId)).then(({ data, error } = {}) => {
      if (live && !error && data?.ok && data.can_mute) setMuted(Boolean(data.muted));
    }, () => {});
    return () => { live = false; };
  }, [threadId]);
  if (muted === null) return null;
  async function toggle() {
    if (saving) return;
    const next = !muted;
    setSaving(true); setMuted(next);
    try {
      const { data, error } = await setNotifyMuted(threadId, next);
      if (error || !data?.ok) throw new Error('x');
    } catch { setMuted(!next); showToast(t.failed, { kind: 'error' }); } finally { setSaving(false); }
  }
  return <IconButton key={muted ? 'muted' : 'on'} icon={muted ? BellOff : BellRing} label={muted ? t.groupUnmute : t.groupMute} onClick={toggle}
    className={`${styles.pushBell} ${muted ? styles.pushBellMuted : styles.pushBellOn}`} data-muted={muted ? '' : undefined} />;
}

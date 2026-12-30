import { useEffect, useRef, useSyncExternalStore } from 'react';
import { supabase } from './supabaseClient';
import { isDemoActive } from '../demo/demoMode';

// Live updates (M20). The database sends a small "ping" over Supabase Realtime (Broadcast, private channels) whenever
// something a screen shows has changed: { k: kind, t?: chat thread id, a?: assignment id }. A ping carries no content;
// the open screen simply asks for its data again through the usual functions and permissions.
// Channels: 'u:<user id>' (the user only) and 'c:<class id>' (the class's teacher and students). Who may listen is
// checked in the database (private.rt_can_listen), and nobody can send on these channels from a browser.
//
// Kinds: chat · board · files · links · topics · lessons · asg (assignments) · layout · roster · classes · notify · progress
// plus 'resync', sent here (not by the database) after a reconnect or when the tab comes back, so every open screen
// catches up on what it may have missed. Screens keep a slow polling fallback; when Realtime is off nothing breaks.

const HIDDEN_PAUSE_MS = 60_000;       // a tab in the background for a minute lets its channels go (saves connections)
const FAILED_RETRY_MS = 5 * 60_000;   // a refused channel is not asked again for 5 minutes (or until the tab comes back)

const listeners = new Set();
const statusListeners = new Set();
const wanted = new Map();             // topic -> how many parts of the app want it
const channels = new Map();           // topic -> { ch, joined, everJoined }
const failedAt = new Map();           // topic -> time it was refused
let status = 'off';                   // 'off' | 'connecting' | 'live'
let paused = false;
let started = false;
let hiddenTimer = null;
let retryTimer = null;

export function emitLive(evt) {
  for (const fn of [...listeners]) { try { fn(evt); } catch { /* one screen's error never stops the others */ } }
}
export function onLive(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; }

function setStatus(next) {
  if (status === next) return;
  status = next;
  statusListeners.forEach((fn) => fn());
}
function updateStatus() {
  const joined = [...channels.values()].some((c) => c.joined);
  setStatus(joined ? 'live' : channels.size ? 'connecting' : 'off');
}
const subscribeStatus = (fn) => { statusListeners.add(fn); return () => { statusListeners.delete(fn); }; };
// 'live' once at least one channel is joined: screens then poll rarely instead of every few seconds.
export function useLiveStatus() { return useSyncExternalStore(subscribeStatus, () => status, () => 'off'); }

const available = () => Boolean(supabase?.channel) && !isDemoActive();

function join(topic) {
  const entry = { ch: null, joined: false, everJoined: false };
  channels.set(topic, entry);
  const ch = supabase.channel(topic, { config: { private: true } });
  entry.ch = ch;
  ch.on('broadcast', { event: 'ping' }, (msg) => emitLive({ ...(msg?.payload ?? {}), topic }));
  ch.subscribe((st) => {
    if (channels.get(topic) !== entry) return;
    if (st === 'SUBSCRIBED') {
      const again = entry.everJoined;
      entry.joined = true; entry.everJoined = true; failedAt.delete(topic);
      updateStatus();
      if (again) emitLive({ k: 'resync', topic }); // back after a dropped connection: catch up
    } else if (st === 'CHANNEL_ERROR') {
      // refused (for example the database part is not installed yet): stop retrying for a while, polling carries on
      failedAt.set(topic, Date.now());
      drop(topic);
      updateStatus();
      scheduleRetry();
    } else {
      entry.joined = false; // TIMED_OUT / CLOSED: the client library joins again by itself
      updateStatus();
    }
  });
}

function drop(topic) {
  const entry = channels.get(topic);
  if (!entry) return;
  channels.delete(topic);
  try { supabase.removeChannel(entry.ch); } catch { /* already gone */ }
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => { retryTimer = null; reconcile(); }, FAILED_RETRY_MS);
}

let authPromise = null;
function reconcile() {
  if (!available()) return;
  if (paused || !started) {
    [...channels.keys()].forEach(drop);
    updateStatus();
    return;
  }
  [...channels.keys()].forEach((t) => { if (!wanted.has(t)) drop(t); });
  const missing = [...wanted.keys()].filter((t) => !channels.has(t)
    && !(failedAt.has(t) && Date.now() - failedAt.get(t) < FAILED_RETRY_MS));
  if (!missing.length) { updateStatus(); return; }
  // make sure the socket carries the signed-in user's token before joining private channels
  authPromise ??= Promise.resolve(supabase.realtime?.setAuth?.()).catch(() => {}).finally(() => { authPromise = null; });
  authPromise.then(() => {
    if (paused || !started) return;
    missing.forEach((t) => { if (wanted.has(t) && !channels.has(t)) join(t); });
    updateStatus();
  });
}

function onVisibility() {
  if (document.visibilityState === 'hidden') {
    clearTimeout(hiddenTimer);
    hiddenTimer = setTimeout(() => { paused = true; reconcile(); }, HIDDEN_PAUSE_MS);
    return;
  }
  clearTimeout(hiddenTimer);
  const wasPaused = paused;
  paused = false;
  failedAt.clear();
  reconcile();
  if (wasPaused || status !== 'live') emitLive({ k: 'resync' }); // the phone slept or the socket was down: catch up
}

// Keeps one topic joined while the calling part of the app is mounted.
export function addLiveTopic(topic) {
  if (!topic) return () => {};
  wanted.set(topic, (wanted.get(topic) ?? 0) + 1);
  reconcile();
  return () => {
    const n = (wanted.get(topic) ?? 1) - 1;
    if (n <= 0) wanted.delete(topic); else wanted.set(topic, n);
    reconcile();
  };
}

export function useLiveTopics(topics) {
  const key = (topics ?? []).filter(Boolean).sort().join(' ');
  useEffect(() => {
    if (!key) return undefined;
    const offs = key.split(' ').map(addLiveTopic);
    return () => offs.forEach((off) => off());
  }, [key]);
}

// Turned on once by the signed-in shell. Without it no channel is joined.
export function useLiveConnection(enabled) {
  useEffect(() => {
    if (!enabled || !available()) return undefined;
    started = true;
    paused = document.visibilityState === 'hidden';
    document.addEventListener('visibilitychange', onVisibility);
    reconcile();
    return () => {
      started = false;
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimeout(hiddenTimer); clearTimeout(retryTimer); retryTimer = null;
      reconcile();
    };
  }, [enabled]);
}

// Calls reload (debounced) when a ping of one of these kinds arrives, and on every 'resync'.
// filter(evt) may narrow it further (for example to one chat thread).
export function useLiveRefresh(kinds, reload, { filter = null, enabled = true, delay = 250 } = {}) {
  const ref = useRef({ reload, filter });
  ref.current = { reload, filter };
  const key = (Array.isArray(kinds) ? kinds : [kinds]).join(',');
  useEffect(() => {
    if (!enabled) return undefined;
    const want = new Set(key.split(','));
    let timer = null;
    const off = onLive((evt) => {
      if (evt.k !== 'resync') {
        if (!want.has(evt.k)) return;
        if (ref.current.filter && !ref.current.filter(evt)) return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => ref.current.reload?.(), delay);
    });
    return () => { off(); clearTimeout(timer); };
  }, [key, enabled, delay]);
}

// A filter for pings on one class's channel.
export const forClass = (classId) => (evt) => evt.topic === `c:${classId}`;

// tests only
export function __resetLive() {
  [...channels.keys()].forEach(drop);
  wanted.clear(); failedAt.clear(); listeners.clear();
  started = false; paused = false; status = 'off';
  clearTimeout(hiddenTimer); clearTimeout(retryTimer); retryTimer = null;
}

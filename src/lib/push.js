import { supabase } from './supabaseClient';
import { isDemoActive } from '../demo/demoMode';

// Phone notifications for new chat messages (M23), with standard Web Push: free, no outside service of our own.
// A device turns them on with one tap (the browser asks the user), its address is kept in push_subscriptions, and the
// chat-push Edge Function sends the notification. Turning off removes the device. Signing out turns them off on this
// device, so whoever signs in next starts with them off.
// iPhone / iPad: only in הבנתי opened from its Home Screen icon (iOS 16.4 and later). In Safari's tab: not available.

// The VAPID public key comes from chat-push (public by design; the private half never leaves Supabase's Vault).
let publicKey = null;
async function vapidPublicKey() {
  if (publicKey) return publicKey;
  const { data, error } = await supabase.functions.invoke('chat-push', { body: { op: 'key' } });
  if (error || typeof data?.public_key !== 'string') throw new Error('no_key');
  publicKey = data.public_key;
  return publicKey;
}
const SW_URL = '/sw.js';
const DEMO_KEY = 'hevanti.demo.push';

const hasWindow = () => typeof window !== 'undefined' && typeof navigator !== 'undefined';

export function isApple() {
  if (!hasWindow()) return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}
export function isStandalone() {
  if (!hasWindow()) return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
}
const supported = () => hasWindow() && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// What the bell shows:
//   'on' | 'off' | 'blocked' (the user refused in the browser or phone settings)
//   'install' (iPhone / iPad outside the Home Screen app) | 'unsupported'
export async function pushState() {
  if (isDemoActive()) { try { return window.localStorage.getItem(DEMO_KEY) === 'on' ? 'on' : 'off'; } catch { return 'off'; } }
  if (!supported()) return isApple() && !isStandalone() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const sub = await currentSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration(SW_URL);
  if (existing) return existing;
  await navigator.serviceWorker.register(SW_URL, { scope: '/' });
  return navigator.serviceWorker.ready;
}
async function currentSubscription() {
  try {
    const reg = await navigator.serviceWorker.getRegistration(SW_URL);
    return reg ? await reg.pushManager.getSubscription() : null;
  } catch { return null; }
}

function keyBytes(base64url) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function save(sub) {
  const json = sub.toJSON();
  const { data, error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: json.endpoint, p_p256dh: json.keys?.p256dh ?? '', p_auth: json.keys?.auth ?? '',
    p_user_agent: (navigator.userAgent || '').slice(0, 300),
  });
  if (error || !data?.ok) throw new Error('save_failed');
}

// Must be called straight from a tap (iPhone asks for permission only then). Returns the new state.
export async function enablePush() {
  if (isDemoActive()) { try { window.localStorage.setItem(DEMO_KEY, 'on'); } catch { /* ignore */ } return 'on'; }
  if (!supported()) return isApple() && !isStandalone() ? 'install' : 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(await vapidPublicKey()) });
  await save(sub);
  return 'on';
}

export async function disablePush() {
  if (isDemoActive()) { try { window.localStorage.removeItem(DEMO_KEY); } catch { /* ignore */ } return 'off'; }
  const sub = await currentSubscription();
  if (!sub) return 'off';
  const endpoint = sub.endpoint;
  try { await supabase.rpc('remove_push_subscription', { p_endpoint: endpoint }); } catch { /* the device is unsubscribed anyway */ }
  try { await sub.unsubscribe(); } catch { /* ignore */ }
  return 'off';
}

// On every app start of a signed-in user whose phone already allows notifications: on by default (Yoav 30.12.2026).
// The device is subscribed if it is not yet (for example after another user signed out on it) and saved again (its
// address can change). No question is asked here: the phone already said yes.
export async function syncPush() {
  if (isDemoActive() || !supported() || Notification.permission !== 'granted') return;
  try {
    const reg = await registration();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(await vapidPublicKey()) });
    await save(sub);
  } catch { /* next start */ }
}

// Before signing out: this device stops getting the user's notifications. Never holds the sign-out for long.
export function disablePushBeforeSignOut() {
  if (isDemoActive() || !supported()) return Promise.resolve();
  return Promise.race([disablePush().catch(() => {}), new Promise((r) => { setTimeout(r, 2500); })]);
}

// After a message was sent: ask the server to notify the other side. Fire and forget; a failure changes nothing.
export function notifyChatMessage(messageId) {
  if (!messageId) return;
  try {
    supabase.functions.invoke('chat-push', { body: { message_id: messageId } }).catch(() => {});
  } catch { /* ignore */ }
}

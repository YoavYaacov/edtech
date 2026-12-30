import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sb = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }));
vi.mock('../supabaseClient', () => ({ supabase: { rpc: sb.rpc, functions: { invoke: sb.invoke } } }));
vi.mock('../../demo/demoMode', () => ({ isDemoActive: () => false }));

import { disablePush, enablePush, notifyChatMessage, pushState, syncPush } from '../push';

const KEY = 'BDzTX61Js5A2LHTcS1Rt2oXwQ4_wR0VmEu8BKh0Od5IA_yGfMiAPHVj1NTJtCSLgdY9O99VjWo_pKHDJBD5sSEk';
const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'P'.repeat(87), auth: 'A'.repeat(22) } }), unsubscribe: vi.fn(async () => true) };
let current; let reg;
function browser({ permission = 'default', ask = 'granted', ua = 'Mozilla/5.0 (Linux; Android 14) Chrome/131' } = {}) {
  current = null;
  reg = { pushManager: { getSubscription: vi.fn(async () => current), subscribe: vi.fn(async () => { current = SUB; return SUB; }) } };
  let registered = false;
  vi.stubGlobal('Notification', { permission, requestPermission: vi.fn(async () => { globalThis.Notification.permission = ask; return ask; }) });
  vi.stubGlobal('PushManager', function PushManager() {});
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
    getRegistration: vi.fn(async () => (registered ? reg : undefined)),
    register: vi.fn(async () => { registered = true; return reg; }),
    get ready() { return Promise.resolve(reg); },
  } });
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: ua });
}
beforeEach(() => { vi.clearAllMocks(); sb.rpc.mockResolvedValue({ data: { ok: true }, error: null }); sb.invoke.mockResolvedValue({ data: { public_key: KEY }, error: null }); });
afterEach(() => { vi.unstubAllGlobals(); delete navigator.serviceWorker; });

describe('phone notifications (M23)', () => {
  it('off until turned on; turning on asks, subscribes with the public key and saves the device', async () => {
    browser();
    expect(await pushState()).toBe('off');
    expect(await enablePush()).toBe('on');
    expect(Notification.requestPermission).toHaveBeenCalled();
    const opts = reg.pushManager.subscribe.mock.calls[0][0];
    expect(opts.userVisibleOnly).toBe(true);
    expect(opts.applicationServerKey).toBeInstanceOf(Uint8Array);
    expect(opts.applicationServerKey.length).toBe(65); // an uncompressed P-256 public key
    expect(sb.invoke).toHaveBeenCalledWith('chat-push', { body: { op: 'key' } }); // the public key comes from the server
    expect(sb.rpc).toHaveBeenCalledWith('save_push_subscription', expect.objectContaining({ p_endpoint: SUB.endpoint, p_p256dh: 'P'.repeat(87), p_auth: 'A'.repeat(22) }));
    expect(await pushState()).toBe('on');
  });

  it('refused in the browser: blocked, nothing saved', async () => {
    browser({ ask: 'denied' });
    expect(await enablePush()).toBe('blocked');
    expect(sb.rpc).not.toHaveBeenCalled();
    expect(await pushState()).toBe('blocked');
  });

  it('the prompt closed without an answer: still off', async () => {
    browser({ ask: 'default' });
    expect(await enablePush()).toBe('off');
    expect(reg?.pushManager.subscribe).not.toHaveBeenCalled();
  });

  it('a failed save is reported (the bell does not claim "on")', async () => {
    browser(); sb.rpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    await expect(enablePush()).rejects.toThrow();
  });

  it('turning off removes the device on the server and in the browser', async () => {
    browser({ permission: 'granted' }); await enablePush(); sb.rpc.mockClear();
    expect(await disablePush()).toBe('off');
    expect(sb.rpc).toHaveBeenCalledWith('remove_push_subscription', { p_endpoint: SUB.endpoint });
    expect(SUB.unsubscribe).toHaveBeenCalled();
  });

  it('on start, a device that is on is saved again; one that is off is left alone', async () => {
    browser({ permission: 'granted' }); await enablePush(); sb.rpc.mockClear();
    await syncPush();
    expect(sb.rpc).toHaveBeenCalledWith('save_push_subscription', expect.anything());
    browser({ permission: 'default' }); sb.rpc.mockClear();
    await syncPush();
    expect(sb.rpc).not.toHaveBeenCalled();
  });

  it('on by default: a phone that already allows notifications is subscribed on start without asking', async () => {
    browser({ permission: 'granted' });
    await syncPush();
    expect(Notification.requestPermission).not.toHaveBeenCalled();
    expect(reg.pushManager.subscribe).toHaveBeenCalled();
    expect(sb.rpc).toHaveBeenCalledWith('save_push_subscription', expect.objectContaining({ p_endpoint: SUB.endpoint }));
  });

  it('iPhone in Safari (not from the Home Screen): asks to open from the icon', async () => {
    vi.stubGlobal('Notification', undefined); delete globalThis.Notification;
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) Safari' });
    expect(await pushState()).toBe('install');
    expect(await enablePush()).toBe('install');
  });

  it('after sending: asks the server with the message id only, and never throws', () => {
    notifyChatMessage('m1');
    expect(sb.invoke).toHaveBeenCalledWith('chat-push', { body: { message_id: 'm1' } });
    sb.invoke.mockRejectedValue(new Error('offline'));
    expect(() => notifyChatMessage('m2')).not.toThrow();
    notifyChatMessage(null);
    expect(sb.invoke.mock.calls.filter((c) => c[1].body.message_id).length).toBe(2);
  });
});

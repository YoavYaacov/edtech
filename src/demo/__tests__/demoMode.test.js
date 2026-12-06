import { afterEach, describe, expect, it } from 'vitest';
import { demoAllowedHost, isDemoActive } from '../demoMode';
import { demoFetch } from '../demoFetch';

afterEach(() => { window.localStorage.clear(); window.history.replaceState({}, '', '/'); });

describe('demo mode gate', () => {
  it('is allowed only on preview hosts and localhost, never on a production-style host', () => {
    expect(demoAllowedHost('edtech-git-batch-m8a-class-env-yoavyaacov.vercel.app')).toBe(true);
    expect(demoAllowedHost('localhost')).toBe(true);
    expect(demoAllowedHost('edtech-yoavyaacov.vercel.app')).toBe(false);
    expect(demoAllowedHost('app.example.com')).toBe(false);
    expect(demoAllowedHost('evil-git-x.example.com')).toBe(false);
  });
  it('turns on with ?demo=1 (remembered) and off with ?demo=0', () => {
    expect(isDemoActive()).toBe(false);
    window.history.replaceState({}, '', '/teacher?demo=1');
    expect(isDemoActive()).toBe(true);
    window.history.replaceState({}, '', '/teacher');
    expect(isDemoActive()).toBe(true);
    window.history.replaceState({}, '', '/teacher?demo=0');
    expect(isDemoActive()).toBe(false);
  });
});

describe('demo backend', () => {
  const get = async (path) => (await demoFetch(`https://demo.invalid/rest/v1/${path}`, { headers: { accept: 'application/json' } })).json();
  it('serves a populated teacher: classes of different sizes (one empty), private students, drafts and published lessons', async () => {
    const classes = await get('classes?select=id,title,members:class_students(student_id)');
    const sizes = Object.fromEntries(classes.map((c) => [c.id, c.members.length]));
    expect(sizes).toMatchObject({ k1: 30, k2: 12, k3: 5, k4: 0 });
    const lessons = await get('lessons?select=*');
    expect(lessons.some((l) => l.published_version_id)).toBe(true);
    expect(lessons.some((l) => !l.published_version_id && !l.is_archived)).toBe(true);
  });
  it('writes change only the in-memory copy and make no network call', async () => {
    const orig = globalThis.fetch; let net = 0; globalThis.fetch = (...a) => { net += 1; return orig(...a); };
    await demoFetch('https://demo.invalid/rest/v1/rpc/set_class_member', { method: 'POST', headers: { accept: 'application/json' }, body: JSON.stringify({ p_class_id: 'k4', p_student_id: 's1', p_member: true }) });
    const k4 = (await get('classes?select=id,members:class_students(student_id)&id=eq.k4'))[0];
    expect(k4.members.map((m) => m.student_id)).toEqual(['s1']);
    expect(net).toBe(0);
    globalThis.fetch = orig;
  });
  it('publishing a lesson without topics is refused like the real RPC', async () => {
    const r = await (await demoFetch('https://demo.invalid/rest/v1/rpc/publish_lesson_version', { method: 'POST', headers: {}, body: JSON.stringify({ p_version_id: 'v4a' }) })).json();
    expect(r).toEqual({ ok: false, reason: 'no_topics' });
  });
});

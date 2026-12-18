import { describe, expect, it, vi } from 'vitest';
import { fetchLatestBuild, reloadFor, shouldReload } from '../appUpdate';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

describe('appUpdate', () => {
  it('reads the live build id, never from cache', async () => {
    const f = vi.fn(async () => ({ ok: true, json: async () => ({ build: 'abc' }) }));
    expect(await fetchLatestBuild(f)).toBe('abc');
    expect(f.mock.calls[0][0]).toMatch(/^\/version\.json\?t=\d+$/);
    expect(f.mock.calls[0][1]).toEqual({ cache: 'no-store' });
  });

  it('treats a missing or broken version file as "nothing new"', async () => {
    expect(await fetchLatestBuild(async () => ({ ok: false }))).toBeNull();
    expect(await fetchLatestBuild(async () => { throw new Error('offline'); })).toBeNull();
    expect(await fetchLatestBuild(async () => ({ ok: true, json: async () => ({}) }))).toBeNull();
  });

  it('reloads only for a different build, and only once per build', () => {
    const s = mem();
    expect(shouldReload('new', 'old', s)).toBe(true);
    expect(shouldReload('old', 'old', s)).toBe(false);
    expect(shouldReload(null, 'old', s)).toBe(false);
    expect(shouldReload('new', null, s)).toBe(false); // dev server: no build id
    const reload = vi.fn();
    reloadFor('new', s, reload);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(shouldReload('new', 'old', s)).toBe(false); // the CDN still served the old page: no loop
    expect(shouldReload('newer', 'old', s)).toBe(true);
  });
});

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAutosave } from '../useAutosave';

const saved = () => Promise.resolve({ data: '2026-12-05T00:00:00Z', error: null });

describe('useAutosave: no text is lost around flush / unmount', () => {
  it('flush() while a save is in flight waits for it and then saves the newer text', async () => {
    const seen = [];
    let release;
    const save = vi.fn((v) => { seen.push(v); return seen.length === 1 ? new Promise((r) => { release = () => r({ data: 'x', error: null }); }) : saved(); });
    const { result, rerender } = renderHook(({ value }) => useAutosave({ value, serverValue: '', save, delay: 10 }), { initialProps: { value: 'a' } });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); // debounce fires: save('a') in flight
    expect(seen).toEqual(['a']);
    rerender({ value: 'ab' }); // typed while the first save is still running
    let flushed;
    await act(async () => { flushed = result.current.flush(); release(); });
    await act(async () => { await flushed; });
    expect(seen).toEqual(['a', 'ab']);
    await expect(flushed).resolves.toBe(true);
  });

  it('flush() reports false when the save fails (so a submit can be stopped)', async () => {
    const save = vi.fn(async () => ({ data: null, error: new Error('offline') }));
    const { result } = renderHook(() => useAutosave({ value: 'text', serverValue: '', save, delay: 10, retryDelay: 100000 }));
    let ok;
    await act(async () => { ok = await result.current.flush(); });
    expect(ok).toBe(false);
  });

  it('unmounting with unsaved text saves it', async () => {
    const save = vi.fn(saved);
    const { unmount } = renderHook(() => useAutosave({ value: 'draft', serverValue: '', save, delay: 100000 }));
    await act(async () => { unmount(); });
    expect(save).toHaveBeenCalledWith('draft');
  });

  it('nothing pending: flush is a no-op that resolves true', async () => {
    const save = vi.fn(saved);
    const { result } = renderHook(() => useAutosave({ value: 'same', serverValue: 'same', save }));
    let ok;
    await act(async () => { ok = await result.current.flush(); });
    expect(ok).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('useAutosave: unexpected save payload', () => {
  it('never exposes a non-timestamp as savedAt (formatting it crashed the page)', async () => {
    const { renderHook, act } = await import('@testing-library/react');
    const save = vi.fn().mockResolvedValue({ data: { ok: true }, error: null });
    const { result } = renderHook(({ v }) => useAutosave({ value: v, serverValue: '', enabled: true, save, delay: 5 }), { initialProps: { v: 'a' } });
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    expect(Number.isNaN(Date.parse(result.current.savedAt))).toBe(false);
  });
});

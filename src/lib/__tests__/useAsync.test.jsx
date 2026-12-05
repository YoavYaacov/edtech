import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAsync } from '../useAsync';
import * as toast from '../../components/ui/Toast';

const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

describe('useAsync (stale-while-revalidate)', () => {
  it('first load: loading -> ready', async () => {
    const { result } = renderHook(() => useAsync(async () => ({ data: [1], error: null }), []));
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toEqual([1]);
  });

  it('reload keeps status ready and data while refreshing (screen is not torn down)', async () => {
    const d = deferred();
    let n = 0;
    const fn = vi.fn(() => (++n === 1 ? Promise.resolve({ data: ['a'], error: null }) : d.promise));
    const { result } = renderHook(() => useAsync(fn, []));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => { result.current.reload(); });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toEqual(['a']);
    expect(result.current.refreshing).toBe(true);
    await act(async () => { d.resolve({ data: ['b'], error: null }); });
    await waitFor(() => expect(result.current.refreshing).toBe(false));
    expect(result.current.data).toEqual(['b']);
    expect(result.current.status).toBe('ready');
  });

  it('a failed background refresh keeps the old data, tells the user, and is not an error screen', async () => {
    const spy = vi.spyOn(toast, 'showToast').mockImplementation(() => 1);
    let n = 0;
    const fn = async () => (++n === 1 ? { data: ['kept'], error: null } : { data: null, error: new Error('x') });
    const { result } = renderHook(() => useAsync(fn, []));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { await result.current.reload(); });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toEqual(['kept']);
    expect(result.current.refreshError).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('a failed FIRST load is an error with no data (an error is never an empty list)', async () => {
    const { result } = renderHook(() => useAsync(async () => ({ data: null, error: new Error('x') }), []));
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.data).toBeNull();
  });

  it('retry after an error is a normal (foreground) load', async () => {
    let n = 0;
    const fn = async () => (++n === 1 ? { data: null, error: new Error('x') } : { data: [2], error: null });
    const { result } = renderHook(() => useAsync(fn, []));
    await waitFor(() => expect(result.current.status).toBe('error'));
    await act(async () => { await result.current.reload(); });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toEqual([2]);
  });

  it('changed dependencies go back to loading (never show the previous entity as if it were the new one)', async () => {
    const { result, rerender } = renderHook(({ id }) => useAsync(async () => ({ data: id, error: null }), [id]), { initialProps: { id: 1 } });
    await waitFor(() => expect(result.current.data).toBe(1));
    rerender({ id: 2 });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.data).toBe(2));
  });

  it('ignores an older response that arrives after a newer one', async () => {
    const first = deferred(); const second = deferred();
    let n = 0;
    const fn = () => (++n === 1 ? Promise.resolve({ data: 'v1', error: null }) : n === 2 ? first.promise : second.promise);
    const { result } = renderHook(() => useAsync(fn, []));
    await waitFor(() => expect(result.current.data).toBe('v1'));
    act(() => { result.current.reload(); });
    act(() => { result.current.reload(); });
    await act(async () => { second.resolve({ data: 'v3', error: null }); });
    await act(async () => { first.resolve({ data: 'v2-stale', error: null }); });
    expect(result.current.data).toBe('v3');
  });

  it('reload can be passed straight to onClick (the event argument is ignored)', async () => {
    let n = 0;
    const fn = async () => ({ data: ++n, error: null });
    const { result } = renderHook(() => useAsync(fn, []));
    await waitFor(() => expect(result.current.data).toBe(1));
    await act(async () => { await result.current.reload({ type: 'click' }); });
    expect(result.current.data).toBe(2);
  });
});

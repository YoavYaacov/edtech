import { useCallback, useEffect, useRef, useState } from 'react';
import { showToast } from '../components/ui/Toast';
import { errors } from '../i18n/he';

// "Load data, show loading/error/ready, allow reload" with stale-while-revalidate.
// fn must return { data, error } (the Supabase response shape).
//
// Two kinds of load:
//  * first load / dependency change  -> status 'loading' (the screen has nothing valid to show yet);
//  * reload() after a successful load -> status stays 'ready', data stays, `refreshing` is true until the answer
//    arrives. The screen is NOT torn down, so open forms, scroll position, filters and upload queues survive.
//    If that background refresh fails the old data stays (with a toast) instead of collapsing into an error screen.
// A failed *first* load still ends in status 'error' with data null, so an error is never shown as an empty list.
export function useAsync(fn, deps) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null, refreshing: false, refreshError: null });
  const requestId = useRef(0);
  const loadedOnce = useRef(false); // true after a successful load for the current deps

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);

  const load = useCallback(async (background) => {
    const id = ++requestId.current;
    if (background && loadedOnce.current) {
      setState((s) => ({ ...s, refreshing: true, refreshError: null }));
    } else {
      loadedOnce.current = false;
      setState((s) => ({ ...s, status: 'loading', error: null, refreshing: false, refreshError: null }));
    }
    const fail = (error) => {
      if (id !== requestId.current) return;
      if (loadedOnce.current) {
        setState((s) => ({ ...s, refreshing: false, refreshError: error }));
        showToast(errors.refreshFailed, { kind: 'error' });
      } else {
        setState({ status: 'error', data: null, error, refreshing: false, refreshError: null });
      }
    };
    try {
      const { data, error } = await run();
      if (id !== requestId.current) return; // a newer request won
      if (error) return fail(error);
      loadedOnce.current = true;
      setState({ status: 'ready', data, error: null, refreshing: false, refreshError: null });
    } catch (error) {
      fail(error);
    }
  }, [run]);

  useEffect(() => { load(false); }, [load]);

  // reload is often passed straight to onClick/onRetry: ignore any argument it is called with.
  const reload = useCallback(() => load(true), [load]);

  return { ...state, reload };
}

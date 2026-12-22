import { useCallback, useEffect, useRef } from 'react';

// Work-process counters for one question (M15), sent to record_answer_activity:
//   * first opening of the question (the server keeps the earliest time)
//   * active seconds: the question is on screen in a visible, focused tab
//   * paste events into the answer editor: how many, total and largest length
// PRIVACY: only counts and lengths leave the browser — never the pasted text itself.
// Best effort: a failed report is simply dropped (it never touches the answer or the autosave).
export const TICK_MS = 10_000;
export const FLUSH_EVERY_MS = 60_000;

const empty = () => ({ active: 0, pastes: 0, chars: 0, max: 0 });
const isActive = () => typeof document !== 'undefined' && document.visibilityState === 'visible'
  && (typeof document.hasFocus !== 'function' || document.hasFocus());

export function useAnswerActivity({ aqId, enabled, report }) {
  const pending = useRef(empty());
  const reportRef = useRef(report);
  reportRef.current = report;

  const flush = useCallback(async () => {
    const p = pending.current;
    if (!p.active && !p.pastes) return;
    pending.current = empty();
    try {
      await reportRef.current({ aqId, opened: false, ...p });
    } catch { /* best effort */ }
  }, [aqId]);

  useEffect(() => {
    if (!enabled || !aqId) return undefined;
    Promise.resolve().then(() => reportRef.current({ aqId, opened: true, ...empty() })).catch(() => {});
    let sinceFlush = 0;
    const tick = setInterval(() => {
      if (isActive()) pending.current.active += TICK_MS / 1000;
      sinceFlush += TICK_MS;
      if (sinceFlush >= FLUSH_EVERY_MS) { sinceFlush = 0; flush(); }
    }, TICK_MS);
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onHide);
      flush();
    };
  }, [aqId, enabled, flush]);

  // onPaste for the element that wraps the answer editor (CodeMirror, textarea or math field all bubble up).
  const onPaste = useCallback((e) => {
    if (!enabled) return;
    let len = 0;
    try { len = (e.clipboardData?.getData('text') ?? '').length; } catch { len = 0; }
    const p = pending.current;
    p.pastes += 1; p.chars += len; p.max = Math.max(p.max, len);
  }, [enabled]);

  return { onPaste, flush };
}

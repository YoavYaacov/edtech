import { useCallback, useEffect, useRef } from 'react';
import { classifyPaste, squash } from '../../lib/copyPrints';

// Work-process signals for one question (M15 + M18), sent to record_answer_activity_v2:
//   * first opening of the question (the server keeps the earliest time)
//   * active seconds: the question is on screen in a visible, focused tab
//   * paste events into the answer editor, sorted by where the text came from (copyPrints.classifyPaste):
//       question  part of the question text or the starter code
//       app       copied inside הבנתי (a lesson, the board, the student's own answer)
//       outside   anything else: another site, an AI chat, a file
//   * typed characters: growth of the answer that did not come from a paste
//   * how much of the outside pastes is still unchanged in the answer (whole lines)
//   * outside pastes within 20 seconds after coming back to the window
// and, separately, snapshots of the answer text (record_answer_snapshot) for the teacher's replay.
// PRIVACY: the counters are numbers only; the pasted text never leaves the browser. Snapshots are the student's own
// answer text, which the teacher already sees when it is submitted.
// Best effort: a failed report is simply dropped (it never touches the answer or the autosave).
export const TICK_MS = 10_000;
export const FLUSH_EVERY_MS = 60_000;
export const SNAPSHOT_EVERY_MS = 30_000;
export const RETURN_WINDOW_MS = 20_000;

const empty = () => ({ active: 0, pastes: 0, chars: 0, max: 0, typed: 0, q: 0, app: 0, ec: 0, ech: 0, emax: 0, rc: 0, rmax: 0 });
const isActive = () => typeof document !== 'undefined' && document.visibilityState === 'visible'
  && (typeof document.hasFocus !== 'function' || document.hasFocus());
const hasCounts = (p) => p.active || p.pastes || p.typed;

// Characters of the outside pastes whose lines still stand unchanged in the answer.
export function keptChars(pastes, value) {
  if (!pastes.length) return null;
  const now = new Set(String(value ?? '').split('\n').map(squash).filter(Boolean));
  let kept = 0;
  for (const lines of pastes) for (const l of lines) if (now.has(l)) kept += l.length;
  return kept;
}

export function useAnswerActivity({ aqId, enabled, report, snapshot, value = '', questionText = '' }) {
  const pending = useRef(empty());
  const reportRef = useRef(report); reportRef.current = report;
  const snapRef = useRef(snapshot); snapRef.current = snapshot;
  const valueRef = useRef(value); valueRef.current = value;
  const qTextRef = useRef(questionText); qTextRef.current = questionText;
  const prevLen = useRef(String(value ?? '').length);
  const pasteBudget = useRef(0);       // the next growth of this size came from a paste, not from typing
  const outside = useRef([]);          // squashed lines of this session's outside pastes (never sent)
  const keptDirty = useRef(false);
  const lastSnap = useRef(value);
  const returnedAt = useRef(0);

  // typing: the growth of the answer that the last paste does not explain
  useEffect(() => {
    const len = String(value ?? '').length;
    const delta = len - prevLen.current;
    prevLen.current = len;
    if (!enabled) { pasteBudget.current = 0; return; }
    if (delta > 0) {
      const fromPaste = Math.min(delta, pasteBudget.current);
      pending.current.typed += delta - fromPaste;
    }
    pasteBudget.current = 0;
    if (outside.current.length) keptDirty.current = true;
  }, [value, enabled]);

  const flush = useCallback(async () => {
    const p = pending.current;
    const kept = keptDirty.current ? keptChars(outside.current, valueRef.current) : null;
    if (!hasCounts(p) && kept === null) return;
    pending.current = empty();
    keptDirty.current = false;
    try {
      await reportRef.current({ aqId, opened: false, ...p, kept });
    } catch { /* best effort */ }
  }, [aqId]);

  const takeSnapshot = useCallback(async () => {
    const v = valueRef.current;
    if (!snapRef.current || v === lastSnap.current) return;
    lastSnap.current = v;
    try { await snapRef.current({ aqId, content: v }); } catch { /* best effort */ }
  }, [aqId]);

  useEffect(() => {
    if (!enabled || !aqId) return undefined;
    Promise.resolve().then(() => reportRef.current({ aqId, opened: true, ...empty(), kept: null })).catch(() => {});
    let sinceFlush = 0;
    let sinceSnap = 0;
    const tick = setInterval(() => {
      if (isActive()) pending.current.active += TICK_MS / 1000;
      sinceFlush += TICK_MS;
      sinceSnap += TICK_MS;
      if (sinceFlush >= FLUSH_EVERY_MS) { sinceFlush = 0; flush(); }
      if (sinceSnap >= SNAPSHOT_EVERY_MS) { sinceSnap = 0; takeSnapshot(); }
    }, TICK_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { flush(); takeSnapshot(); } else returnedAt.current = Date.now();
    };
    const onFocus = () => { returnedAt.current = Date.now(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      flush();
      takeSnapshot();
    };
  }, [aqId, enabled, flush, takeSnapshot]);

  // onPaste for the element that wraps the answer editor (CodeMirror, textarea or math field all bubble up).
  const onPaste = useCallback((e) => {
    if (!enabled) return;
    let text = '';
    try { text = e.clipboardData?.getData('text') ?? ''; } catch { text = ''; }
    const len = text.length;
    const p = pending.current;
    p.pastes += 1; p.chars += len; p.max = Math.max(p.max, len);
    pasteBudget.current += len;
    const kind = classifyPaste(text, { questionText: qTextRef.current, before: valueRef.current });
    if (kind === 'question') p.q += len;
    else if (kind === 'app') p.app += len;
    else {
      p.ec += 1; p.ech += len; p.emax = Math.max(p.emax, len);
      if (Date.now() - returnedAt.current <= RETURN_WINDOW_MS) { p.rc += 1; p.rmax = Math.max(p.rmax, len); }
      const lines = text.split('\n').map(squash).filter(Boolean);
      if (lines.length) { outside.current.push(lines); keptDirty.current = true; }
    }
  }, [enabled]);

  const flushAll = useCallback(async () => { await flush(); await takeSnapshot(); }, [flush, takeSnapshot]);
  return { onPaste, flush: flushAll };
}

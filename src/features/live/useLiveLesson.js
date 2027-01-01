import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { isDemoActive } from '../../demo/demoMode';
import { fetchBoard, fetchLiveState } from './liveApi';
import { fromList } from './board/boardModel';
import { applyMessage, mergeFetched } from './liveSync';

// One live lesson, kept up to date: the state is read once (live_state), then every message on the class's private
// topic 'l:<class id>' is applied (applyMessage). The whole state is read again after a lost message, a structural
// change, a reconnect, the tab coming back, and every so often as a safety net (slowly while connected, every few
// seconds while not), so a student who lost the connection or joined late always catches up without reloading.
// The channel is joined only while the lesson screen is open. No presence (the free plan allows 20 presence
// messages/s for the whole project; a class of 40 joining at once would pass it).
const SAFETY_LIVE_MS = 45_000;
const SAFETY_OFF_MS = 4_000;

// applyMessages: true (a student's screen: apply every message), false (apply none), or a function
// (message, state) => 'apply' | 'refetch' | 'ignore' (the teacher's screen, M32: teacherMessageMode).
export function useLiveLesson(lessonId, { applyMessages = true } = {}) {
  const [state, setState] = useState(null);           // { ok, can_manage, lesson, items } | { ok: false } | null while loading
  const [error, setError] = useState(false);
  const [conn, setConn] = useState('connecting');      // connecting | live | offline
  const stateRef = useRef(null);
  stateRef.current = state;
  const reading = useRef(null);
  const again = useRef(false);
  const refetchTimer = useRef(null);
  const lastMsgAt = useRef(0);
  const latency = useRef([]);

  const read = useCallback(async () => {
    if (!lessonId) return;
    if (reading.current) { again.current = true; return; }
    reading.current = (async () => {
      do {
        again.current = false;
        const { data, error: err } = await fetchLiveState(lessonId);
        if (err) { setError(true); continue; }
        setError(false);
        if (!data?.ok) { setState(data ?? { ok: false }); continue; }
        setState((cur) => (cur?.ok ? { ...mergeFetched(cur, data) } : data));
      } while (again.current);
    })().finally(() => { reading.current = null; });
  }, [lessonId]);

  // one board page (M29): read when it is shown and its rev is newer than what is held, or when a message cannot be applied
  const boardReads = useRef(new Map()); // item id -> promise
  const loadBoard = useCallback((itemId) => {
    if (!itemId || boardReads.current.has(itemId)) return boardReads.current.get(itemId);
    const p = fetchBoard(itemId).then(({ data, error: err }) => {
      if (err || !data?.ok) return;
      setState((cur) => {
        if (!cur?.ok) return cur;
        const held = cur.boards?.[itemId];
        if (held && held.rev > data.rev) return cur;
        const next = { ...cur, boards: { ...(cur.boards ?? {}), [itemId]: { rev: data.rev, objs: fromList(data.objects) } } };
        stateRef.current = next;
        return next;
      });
    }).finally(() => { boardReads.current.delete(itemId); });
    boardReads.current.set(itemId, p);
    return p;
  }, []);

  const soon = useCallback((ms = 150) => {
    clearTimeout(refetchTimer.current);
    refetchTimer.current = setTimeout(read, ms);
  }, [read]);

  useEffect(() => { setState(null); read(); return () => clearTimeout(refetchTimer.current); }, [read]);

  const classId = state?.ok ? state.lesson.class_id : null;

  // the channel
  useEffect(() => {
    if (!classId || !supabase?.channel || isDemoActive()) { setConn(isDemoActive() ? 'live' : 'connecting'); return undefined; }
    let alive = true;
    let ch = null;
    let everJoined = false;
    const opts = { config: { private: true } };
    (async () => {
      try { await supabase.realtime?.setAuth?.(); } catch { /* the socket keeps its token */ }
      if (!alive) return;
      ch = supabase.channel(`l:${classId}`, opts);
      ch.on('broadcast', { event: 'live' }, (msg) => {
        const p = msg?.payload;
        if (!p) return;
        lastMsgAt.current = Date.now();
        if (p.ts) { latency.current.push(Date.now() - p.ts); if (latency.current.length > 50) latency.current.shift(); }
        const cur = stateRef.current;
        const mode = typeof applyMessages === 'function' ? applyMessages(p, cur) : applyMessages ? 'apply' : 'ignore';
        if (mode === 'ignore') return;
        if (mode === 'refetch' || !cur?.ok) { soon(); return; }
        const { state: next, refetch, refetchBoard } = applyMessage(cur, p);
        if (next !== cur) { stateRef.current = next; setState(next); }
        if (refetch) soon();
        if (refetchBoard) loadBoard(refetchBoard);
      });
      ch.subscribe((status) => {
        if (!alive) return;
        if (status === 'SUBSCRIBED') {
          setConn('live');
          if (everJoined) soon(0); // back after a drop: catch up
          everJoined = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setConn('offline');
        }
      });
    })();
    return () => { alive = false; if (ch) { try { supabase.removeChannel(ch); } catch { /* gone */ } } };
  }, [classId, applyMessages, soon, loadBoard]);

  // safety net + tab back + network back
  useEffect(() => {
    if (!lessonId) return undefined;
    const tick = setInterval(() => { if (document.visibilityState === 'visible') read(); }, conn === 'live' ? SAFETY_LIVE_MS : SAFETY_OFF_MS);
    const onVis = () => { if (document.visibilityState === 'visible') soon(0); };
    const onOnline = () => soon(0);
    const onOffline = () => setConn('offline');
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => { clearInterval(tick); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
  }, [lessonId, conn, read, soon]);

  return { state, setState, error, conn, reload: read, latency, loadBoard };
}

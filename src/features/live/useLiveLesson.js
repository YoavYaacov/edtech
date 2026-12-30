import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { isDemoActive } from '../../demo/demoMode';
import { fetchLiveState } from './liveApi';
import { applyMessage, mergeFetched } from './liveSync';

// One live lesson, kept up to date: the state is read once (live_state), then every message on the class's private
// topic 'l:<class id>' is applied (applyMessage). The whole state is read again after a lost message, a structural
// change, a reconnect, the tab coming back, and every so often as a safety net (slowly while connected, every few
// seconds while not), so a student who lost the connection or joined late always catches up without reloading.
// The channel is joined only while the lesson screen is open. presence: 'track' (a student: counted as watching) or
// 'count' (the teacher: gets the number of students watching).
const SAFETY_LIVE_MS = 45_000;
const SAFETY_OFF_MS = 4_000;

export function useLiveLesson(lessonId, { presence = null, applyMessages = true, userId = null } = {}) {
  const [state, setState] = useState(null);           // { ok, can_manage, lesson, items } | { ok: false } | null while loading
  const [error, setError] = useState(false);
  const [conn, setConn] = useState('connecting');      // connecting | live | offline
  const [viewers, setViewers] = useState(0);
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
    const opts = { config: { private: true, ...(presence ? { presence: { key: userId ?? 'x' } } : {}) } };
    (async () => {
      try { await supabase.realtime?.setAuth?.(); } catch { /* the socket keeps its token */ }
      if (!alive) return;
      ch = supabase.channel(`l:${classId}`, opts);
      ch.on('broadcast', { event: 'live' }, (msg) => {
        const p = msg?.payload;
        if (!p) return;
        lastMsgAt.current = Date.now();
        if (p.ts) { latency.current.push(Date.now() - p.ts); if (latency.current.length > 50) latency.current.shift(); }
        if (!applyMessages) return;
        const cur = stateRef.current;
        if (!cur?.ok) { soon(); return; }
        const { state: next, refetch } = applyMessage(cur, p);
        if (next !== cur) { stateRef.current = next; setState(next); }
        if (refetch) soon();
      });
      if (presence === 'count') {
        ch.on('presence', { event: 'sync' }, () => {
          const st = ch.presenceState();
          setViewers(Object.keys(st).filter((k) => k !== userId).length);
        });
      }
      ch.subscribe(async (status) => {
        if (!alive) return;
        if (status === 'SUBSCRIBED') {
          setConn('live');
          if (presence === 'track') { try { await ch.track({ r: 's' }); } catch { /* presence is only a count */ } }
          if (everJoined) soon(0); // back after a drop: catch up
          everJoined = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setConn('offline');
        }
      });
    })();
    return () => { alive = false; if (ch) { try { supabase.removeChannel(ch); } catch { /* gone */ } } };
  }, [classId, presence, userId, applyMessages, soon]);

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

  return { state, setState, error, conn, viewers, reload: read, latency };
}

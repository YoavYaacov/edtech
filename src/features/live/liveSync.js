// Pure logic of the live lesson's sync (no React, no network): tested in __tests__/liveSync.test.js.
//
// Messages on 'l:<class id>' (event 'live', sent by the database, M28): { t, l: lesson id, s: seq, ... }
//   code: { i: item, r: rev, c: whole code, at: teacher's line, hl: highlighted lines }
//   run:  { i: item, run: terminal snapshot }
//   meta: { st: status, a: active item } — something structural changed: read the state again
// seq grows by one per message. A message at or below the known seq is old and dropped; a jump means one was lost
// (or the student just reconnected), so the whole state is read again. Code and run messages are complete in
// themselves, so they are applied at once even when a read is also needed.

export function applyMessage(state, msg) {
  if (!state?.lesson || !msg || msg.l !== state.lesson.id) return { state, refetch: false };
  const seq = Number(msg.s) || 0;
  if (seq <= (state.lesson.seq ?? 0)) return { state, refetch: false };
  const gap = seq > (state.lesson.seq ?? 0) + 1;
  const lesson = { ...state.lesson, seq };
  if (msg.t === 'code' || msg.t === 'run') {
    const idx = state.items.findIndex((it) => it.id === msg.i);
    if (idx < 0) return { state: { ...state, lesson }, refetch: true };
    const items = state.items.slice();
    items[idx] = msg.t === 'code'
      ? { ...items[idx], code: msg.c ?? '', rev: msg.r ?? items[idx].rev, at_line: msg.at ?? null, highlight: Array.isArray(msg.hl) ? msg.hl : [] }
      : { ...items[idx], run: msg.run ?? null };
    return { state: { ...state, lesson, items }, refetch: gap };
  }
  if (msg.t === 'meta') {
    const known = msg.a && state.items.some((it) => it.id === msg.a);
    return { state: { ...state, lesson: { ...lesson, status: msg.st ?? lesson.status, active_item_id: known ? msg.a : lesson.active_item_id } }, refetch: true };
  }
  return { state: { ...state, lesson }, refetch: gap };
}

// A fresh read replaces the state unless messages that arrived meanwhile are newer.
export function mergeFetched(current, fetched) {
  if (!fetched?.lesson) return current;
  if (current?.lesson && current.lesson.id === fetched.lesson.id && (current.lesson.seq ?? 0) > (fetched.lesson.seq ?? 0)) return current;
  return fetched;
}

// Sends the latest value per key, at most once per `interval` ms, one request at a time (so the database sees the
// teacher's batches in order). A failed send is kept and tried again (2 s, then up to 15 s) unless a newer value
// replaced it. onState('saving' | 'saved' | 'error').
export function createSender(send, { interval = 400, onState = () => {}, onRefused = () => {}, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const pending = new Map();
  let inflight = false;
  let last = 0;
  let timer = null;
  let failures = 0;
  let idle = [];
  const settle = () => { if (!inflight && !pending.size) { const w = idle; idle = []; w.forEach((r) => r()); } };

  function schedule(delay) {
    if (timer) return;
    timer = setTimer(() => { timer = null; pump(); }, Math.max(0, delay));
  }
  async function pump() {
    if (inflight || !pending.size) { settle(); return; }
    const wait = idle.length ? 0 : last + interval - now(); // a flush sends everything now
    if (wait > 0) { schedule(wait); return; }
    const [key, value] = pending.entries().next().value;
    pending.delete(key);
    inflight = true; last = now(); onState('saving');
    let ok = false;
    let refused = null;
    try {
      const res = await send(key, value);
      ok = !res?.error;
      if (ok && res?.data?.ok === false) refused = res.data; // the database said no (lesson ended, too long…): never retried
    } catch { ok = false; }
    inflight = false;
    if (refused) onRefused(key, value, refused);
    if (!ok) {
      if (!pending.has(key)) pending.set(key, value);
      failures += 1; onState('error');
      schedule(Math.min(15000, 2000 * failures));
      return;
    }
    failures = 0;
    if (pending.size) pump(); else { onState('saved'); settle(); }
  }
  return {
    push(key, value) { pending.set(key, value); pump(); },
    // send what is waiting now (switching example, running, leaving): resolves when nothing is waiting or in flight,
    // or after maxMs at the latest (offline: the work goes on, the sender keeps trying in the background)
    flush(maxMs = 2500) {
      if (timer) { clearTimer(timer); timer = null; }
      const p = new Promise((r) => { idle.push(r); });
      pump();
      return Promise.race([p, new Promise((r) => { setTimer(r, maxMs); })]);
    },
    get busy() { return inflight || pending.size > 0; },
    dispose() { if (timer) clearTimer(timer); timer = null; pending.clear(); settle(); },
  };
}

// The terminal as sent to the class: the transcript (output and typed input), its status and the code version that ran.
// Long output keeps its end (the newest lines matter most) within ~24 000 characters.
const MAX_OUT = 24000;
export function runSnapshot({ phase, lines, waiting, result }, { id, rev, startedAt }) {
  let total = 0;
  const kept = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const text = String(lines[i].text ?? '');
    if (total + text.length > MAX_OUT) { kept.unshift({ k: lines[i].kind === 'in' ? 'in' : 'out', t: text.slice(text.length - (MAX_OUT - total)) }); total = MAX_OUT; break; }
    kept.unshift({ k: lines[i].kind === 'in' ? 'in' : 'out', t: text }); total += text.length;
  }
  const done = phase === 'done';
  return {
    id, rev, at: startedAt, st: phase === 'starting' ? 'starting' : phase === 'running' ? (waiting ? 'waiting' : 'running') : done ? 'done' : 'idle',
    status: done ? result?.status ?? null : null,
    lines: kept,
    cut: total >= MAX_OUT || undefined,
    out: !lines.length && done && result?.output && result.status !== 'INTERNAL' ? String(result.output).slice(-MAX_OUT) : undefined,
    exc: done && result?.exception ? String(result.exception).slice(0, 4000) : undefined,
    w: done && result?.wrapped ? true : undefined,
    ms: done ? (result?.compileMs != null ? result.compileMs + (result.runMs ?? 0) : result?.ms ?? undefined) : undefined,
  };
}

// The lines the terminal shows from a snapshot.
export function snapshotLines(run) {
  if (!run) return [];
  const lines = (run.lines ?? []).map((l) => ({ kind: l.k === 'in' ? 'in' : 'out', text: l.t ?? '' }));
  if (!lines.length && run.out) lines.push({ kind: 'out', text: run.out });
  return lines;
}

// javac errors point at lines: "Main.java:5: error: ..." (the runner may wrap the code in a class; then line numbers
// shift by the wrapper's lines, so only unwrapped code is marked).
export function compileErrorLines(text) {
  const out = [];
  const re = /\.java:(\d+): error: ([^\n]*)/g;
  let m;
  while ((m = re.exec(String(text ?? ''))) && out.length < 20) out.push({ line: Number(m[1]), text: m[2].trim() });
  return out;
}

export const TEMPLATES = {
  java: 'public class Main\n{\n    public static void main(String[] args)\n    {\n        // your code here\n    }\n}\n',
  csharp: 'using System;\n\nclass Program\n{\n    static void Main(string[] args)\n    {\n        // your code here\n    }\n}\n',
};

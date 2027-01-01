// Pure logic of the live lesson's sync (no React, no network): tested in __tests__/liveSync.test.js.
import { applyOps } from './board/boardModel';
//
// Messages on 'l:<class id>' (event 'live', sent by the database, M28): { t, l: lesson id, s: seq, ... }
//   code: { i: item, r: rev, at: teacher's line, hl: highlighted lines } plus either c: the whole code, or
//         d: [from, to, inserted] + b: the version it applies to (applied only when the student holds version b)
//   run:  { i: item, run: terminal snapshot }
//   meta: { st: status, a: active item } — something structural changed: read the state again
//   ctl:  who writes the code changed (M32): read the state again (the message carries no name or id)
//   hand: a student raised or lowered a hand (M32): only the teacher's screen reads the state again; students skip it
//   board: { i: item, r: new rev, b: the rev it applies to, ops? } (M29). The page's objects live in state.boards
//         (id -> { rev, objs: Map }), read separately (live_board). Ops are applied when the student holds rev b;
//         otherwise (or when a big batch came without its ops) the page is read again: { refetchBoard: item }.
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
    const it = items[idx];
    if (msg.t === 'code') {
      let code;
      if (typeof msg.c === 'string') code = msg.c;
      else if (Array.isArray(msg.d) && Number(msg.b) === Number(it.rev)) {
        const [f, to, ins] = msg.d;
        code = (it.code ?? '').slice(0, f) + (ins ?? '') + (it.code ?? '').slice(to);
      } else {
        return { state: { ...state, lesson }, refetch: true }; // an edit against a version this student does not hold
      }
      items[idx] = { ...it, code, rev: msg.r ?? it.rev, at_line: msg.at ?? null, highlight: Array.isArray(msg.hl) ? msg.hl : [] };
    } else {
      items[idx] = { ...it, run: msg.run ?? null };
    }
    return { state: { ...state, lesson, items }, refetch: gap };
  }
  if (msg.t === 'board') {
    const idx = state.items.findIndex((it) => it.id === msg.i);
    if (idx < 0) return { state: { ...state, lesson }, refetch: true };
    const items = state.items.slice();
    items[idx] = { ...items[idx], rev: msg.r ?? items[idx].rev };
    const board = state.boards?.[msg.i];
    if (!board) return { state: { ...state, lesson, items }, refetch: gap }; // not opened yet: read when it is shown
    if (!Array.isArray(msg.ops) || Number(msg.b) !== Number(board.rev)) {
      return { state: { ...state, lesson, items }, refetch: gap, refetchBoard: msg.i };
    }
    const boards = { ...state.boards, [msg.i]: { rev: msg.r, objs: applyOps(board.objs, msg.ops) } };
    return { state: { ...state, lesson, items, boards }, refetch: gap };
  }
  if (msg.t === 'ctl') return { state: { ...state, lesson }, refetch: true };
  if (msg.t === 'meta') {
    const known = msg.a && state.items.some((it) => it.id === msg.a);
    return { state: { ...state, lesson: { ...lesson, status: msg.st ?? lesson.status, active_item_id: known ? msg.a : lesson.active_item_id } }, refetch: true };
  }
  return { state: { ...state, lesson }, refetch: gap };
}

// The teacher's screen (M32): it is the source of its own typing, so it reads back only what others change:
// 'hand' and 'ctl' read the state again; a code or terminal message is applied while a student writes the code.
export function teacherMessageMode(msg, state) {
  if (!msg) return 'ignore';
  if (msg.t === 'hand' || msg.t === 'ctl') return 'refetch';
  if ((msg.t === 'code' || msg.t === 'run') && state?.lesson?.control?.u) return 'apply';
  return 'ignore';
}

// A fresh read replaces the state unless messages that arrived meanwhile are newer.
export function mergeFetched(current, fetched) {
  if (!fetched?.lesson) return current;
  if (current?.lesson && current.lesson.id === fetched.lesson.id && (current.lesson.seq ?? 0) > (fetched.lesson.seq ?? 0)) return current;
  return current?.boards && current.lesson?.id === fetched.lesson.id ? { ...fetched, boards: current.boards } : fetched;
}

// Sends the latest value per key, at most once per `interval` ms, one request at a time (so the database sees the
// teacher's batches in order). A failed send is kept and tried again (2 s, then up to 15 s) unless a newer value
// replaced it. onState('saving' | 'saved' | 'error').
// limiter (optional, shared by several senders): { next, spacing } — the class's whole message budget, so code and
// terminal updates together stay under the Realtime limit (every student's copy of a message counts).
// merge (optional): (older, newer) => value. Without it a newer value replaces the waiting one (code: the latest code
// wins); with it they are combined (board ops: nothing drawn is ever dropped, also when a send fails).
export function createSender(send, { interval = 400, limiter = null, merge = null, onState = () => {}, onRefused = () => {}, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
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
    const wait = idle.length ? 0 : Math.max(last + interval - now(), limiter ? limiter.next - now() : 0); // a flush sends now
    if (wait > 0) { schedule(wait); return; }
    const [key, value] = pending.entries().next().value;
    pending.delete(key);
    inflight = true; last = now(); onState('saving');
    if (limiter) limiter.next = last + (limiter.spacing ?? 0);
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
      else if (merge) pending.set(key, merge(value, pending.get(key)));
      failures += 1; onState('error');
      schedule(Math.min(15000, 2000 * failures));
      return;
    }
    failures = 0;
    if (pending.size) pump(); else { onState('saved'); settle(); }
  }
  return {
    push(key, value) { pending.set(key, merge && pending.has(key) ? merge(pending.get(key), value) : value); pump(); },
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

// Realtime free plan: 100 messages/s for the whole project, and every student's copy counts. The lesson keeps to about
// 80/s: with the teacher and n students, one message every (n + 1) / 80 s at most (9 students: no extra wait).
export const spacingFor = (members) => Math.ceil(((Number(members) || 0) + 1) * 1000 / 80);

// The board's batches (M29) also watch the monthly quota (free plan: 2 million Realtime messages a month; each batch is
// one message per student). A small group gets a batch every 150 ms; a class of 40 one a second, which students see as
// smooth handwriting because each batch's points are drawn gradually (useReveal).
export const boardIntervalFor = (members) => Math.max(150, Math.min(1200, ((Number(members) || 0) + 1) * 25));

// One edit that turns `before` into `after` (common start and end kept): { f, t, i } in UTF-16 units, like String.slice.
export function diffOne(before, after) {
  const a = before ?? ''; const b = after ?? '';
  let f = 0;
  const max = Math.min(a.length, b.length);
  while (f < max && a.charCodeAt(f) === b.charCodeAt(f)) f += 1;
  let ea = a.length; let eb = b.length;
  while (ea > f && eb > f && a.charCodeAt(ea - 1) === b.charCodeAt(eb - 1)) { ea -= 1; eb -= 1; }
  return { f, t: ea, i: b.slice(f, eb) };
}

// The terminal as sent to the class: the transcript (output and typed input), its status and the code version that ran.
// Long output keeps its end (the newest lines matter most) within ~24 000 characters.
const MAX_OUT = 24000;
const MAX_OUT_RUNNING = 6000; // while it runs, only the newest output is sent (the whole of it when it ends)
export function runSnapshot({ phase, lines, waiting, result }, { id, rev, startedAt }) {
  const cap = phase === 'done' ? MAX_OUT : MAX_OUT_RUNNING;
  let total = 0;
  const kept = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const text = String(lines[i].text ?? '');
    if (total + text.length > cap) { kept.unshift({ k: lines[i].kind === 'in' ? 'in' : 'out', t: text.slice(text.length - (cap - total)) }); total = cap; break; }
    kept.unshift({ k: lines[i].kind === 'in' ? 'in' : 'out', t: text }); total += text.length;
  }
  const done = phase === 'done';
  return {
    id, rev, at: startedAt, st: phase === 'starting' ? 'starting' : phase === 'running' ? (waiting ? 'waiting' : 'running') : done ? 'done' : 'idle',
    status: done ? result?.status ?? null : null,
    lines: kept,
    cut: total >= cap || undefined,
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

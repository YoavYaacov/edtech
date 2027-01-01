import { describe, expect, it, vi } from 'vitest';
import { applyMessage, compileErrorLines, createSender, mergeFetched, runSnapshot, snapshotLines, teacherMessageMode } from '../liveSync';

const base = () => ({ ok: true, lesson: { id: 'L', seq: 5, status: 'live', active_item_id: 'a' },
  items: [{ id: 'a', code: 'x', rev: 1, highlight: [] }, { id: 'b', code: 'y', rev: 1, highlight: [] }] });

describe('applyMessage', () => {
  it('applies the next code message in place', () => {
    const { state, refetch } = applyMessage(base(), { l: 'L', s: 6, t: 'code', i: 'a', r: 2, c: 'new', at: 3, hl: [3] });
    expect(state.items[0]).toMatchObject({ code: 'new', rev: 2, at_line: 3, highlight: [3] });
    expect(state.lesson.seq).toBe(6);
    expect(refetch).toBe(false);
  });
  it('drops an old or repeated message', () => {
    const s0 = base();
    expect(applyMessage(s0, { l: 'L', s: 5, t: 'code', i: 'a', c: 'old' }).state).toBe(s0);
    expect(applyMessage(s0, { l: 'L', s: 3, t: 'code', i: 'a', c: 'old' }).state.items[0].code).toBe('x');
  });
  it('a gap applies the code but asks for a full read', () => {
    const { state, refetch } = applyMessage(base(), { l: 'L', s: 9, t: 'code', i: 'b', r: 4, c: 'later' });
    expect(state.items[1].code).toBe('later');
    expect(refetch).toBe(true);
  });
  it('ignores another lesson on the same class channel', () => {
    const s0 = base();
    expect(applyMessage(s0, { l: 'OTHER', s: 6, t: 'code', i: 'a', c: 'z' }).state).toBe(s0);
  });
  it('meta switches the active example at once and asks for a read', () => {
    const { state, refetch } = applyMessage(base(), { l: 'L', s: 6, t: 'meta', st: 'paused', a: 'b' });
    expect(state.lesson).toMatchObject({ status: 'paused', active_item_id: 'b' });
    expect(refetch).toBe(true);
  });
  it('an unknown example asks for a read', () => {
    expect(applyMessage(base(), { l: 'L', s: 6, t: 'code', i: 'new', c: 'z' }).refetch).toBe(true);
  });
  it('run messages replace the terminal of that example', () => {
    const { state } = applyMessage(base(), { l: 'L', s: 6, t: 'run', i: 'a', run: { st: 'done', status: 'OK', lines: [{ k: 'out', t: 'hi' }] } });
    expect(state.items[0].run.status).toBe('OK');
  });
});

describe('mergeFetched', () => {
  it('keeps newer live state over an older read', () => {
    const cur = base(); cur.lesson.seq = 9;
    expect(mergeFetched(cur, base())).toBe(cur);
  });
  it('takes a newer read', () => {
    const fresh = base(); fresh.lesson.seq = 7;
    expect(mergeFetched(base(), fresh)).toBe(fresh);
  });
});

describe('createSender', () => {
  it('sends at most once per interval, one at a time, latest value wins', async () => {
    vi.useFakeTimers();
    const sent = [];
    let resolve;
    const s = createSender((k, v) => { sent.push(v); return new Promise((r) => { resolve = () => r({ data: { ok: true } }); }); }, { interval: 400 });
    s.push('a', 1);
    s.push('a', 2);
    s.push('a', 3);
    expect(sent).toEqual([1]);       // first goes at once; the rest wait for it
    resolve(); await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([1]);       // waits for the interval
    await vi.advanceTimersByTimeAsync(400);
    expect(sent).toEqual([1, 3]);    // 2 was replaced by 3
    resolve(); await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([1, 3]);
    vi.useRealTimers();
  });
  it('retries a failed send and reports the error', async () => {
    vi.useFakeTimers();
    const states = [];
    let fail = true;
    const sent = [];
    const s = createSender(async (k, v) => { sent.push(v); return fail ? { error: new Error('net') } : { data: { ok: true } }; }, { interval: 100, onState: (x) => states.push(x) });
    s.push('a', 'v1');
    await vi.advanceTimersByTimeAsync(0);
    expect(states).toContain('error');
    fail = false;
    await vi.advanceTimersByTimeAsync(2100);
    expect(sent).toEqual(['v1', 'v1']);
    expect(states.at(-1)).toBe('saved');
    vi.useRealTimers();
  });
  it('does not retry a refusal from the database', async () => {
    vi.useFakeTimers();
    const sent = [];
    const refused = vi.fn();
    const s = createSender(async (k, v) => { sent.push(v); return { data: { ok: false, reason: 'ended' } }; }, { interval: 100, onRefused: refused });
    s.push('a', 1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual([1]);
    expect(refused).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
  it('flush sends what waits and resolves when idle', async () => {
    const sent = [];
    const s = createSender(async (k, v) => { sent.push(`${k}${v}`); return { data: { ok: true } }; }, { interval: 10000 });
    s.push('a', 1);
    await Promise.resolve();
    s.push('a', 2); s.push('b', 1);
    await s.flush();
    expect(sent).toEqual(['a1', 'a2', 'b1']);
    expect(s.busy).toBe(false);
  });
});

describe('run snapshots', () => {
  it('keeps the end of very long output', () => {
    const lines = [{ kind: 'out', text: 'a'.repeat(30000) }, { kind: 'out', text: 'END' }];
    const snap = runSnapshot({ phase: 'done', lines, waiting: false, result: { status: 'OK' } }, { id: 'r', rev: 2 });
    const text = snap.lines.map((l) => l.t).join('');
    expect(text.length).toBeLessThanOrEqual(24000);
    expect(text.endsWith('END')).toBe(true);
    expect(snap.cut).toBe(true);
  });
  it('carries status, rev and typed input', () => {
    const snap = runSnapshot({ phase: 'running', lines: [{ kind: 'out', text: 'n? ' }, { kind: 'in', text: '4\n' }], waiting: true, result: null }, { id: 'r', rev: 7 });
    expect(snap).toMatchObject({ st: 'waiting', rev: 7, status: null });
    expect(snapshotLines(snap)).toEqual([{ kind: 'out', text: 'n? ' }, { kind: 'in', text: '4\n' }]);
  });
  it('a compile error that finished at once shows its output', () => {
    const snap = runSnapshot({ phase: 'done', lines: [], waiting: false, result: { status: 'COMPILE_ERROR', output: 'Main.java:3: error: x' } }, { id: 'r', rev: 1 });
    expect(snapshotLines(snap)[0].text).toContain('error');
  });
});

describe('compileErrorLines', () => {
  it('finds javac lines', () => {
    expect(compileErrorLines("Main.java:5: error: ';' expected\n  x\nMain.java:9: error: cannot find symbol")).toEqual([
      { line: 5, text: "';' expected" }, { line: 9, text: 'cannot find symbol' }]);
  });
});

describe('edits instead of whole code', () => {
  it('diffOne gives the one changed range', async () => {
    const { diffOne } = await import('../liveSync');
    expect(diffOne('int x = 1;', 'int xy = 1;')).toEqual({ f: 5, t: 5, i: 'y' });
    expect(diffOne('abc', 'abc')).toEqual({ f: 3, t: 3, i: '' });
    expect(diffOne('a\nb\nc', 'a\nc')).toEqual({ f: 2, t: 4, i: '' });
    const before = 'for (int i = 0; i < n; i++)'; const after = 'for (int j = 0; j < n; j++)';
    const d = diffOne(before, after);
    expect(before.slice(0, d.f) + d.i + before.slice(d.t)).toBe(after);
  });
  it('a student applies an edit against the version it holds', () => {
    const { state, refetch } = applyMessage(base(), { l: 'L', s: 6, t: 'code', i: 'a', r: 2, b: 1, d: [1, 1, 'yz'] });
    expect(state.items[0]).toMatchObject({ code: 'xyz', rev: 2 });
    expect(refetch).toBe(false);
  });
  it('an edit against another version is not applied: read again', () => {
    const { state, refetch } = applyMessage(base(), { l: 'L', s: 6, t: 'code', i: 'a', r: 3, b: 2, d: [0, 0, 'q'] });
    expect(state.items[0].code).toBe('x');
    expect(refetch).toBe(true);
  });
  it('spacing grows with the class', async () => {
    const { spacingFor } = await import('../liveSync');
    expect(spacingFor(9)).toBe(125);
    expect(spacingFor(40)).toBe(513);
  });
});

describe('student writes the code (M32)', () => {
  const st = (control = null) => ({ lesson: { id: 'L', seq: 4, control }, items: [{ id: 'i1', code: 'a', rev: 1 }] });
  it('ctl reads the state again', () => {
    const { refetch, state } = applyMessage(st(), { l: 'L', s: 5, t: 'ctl' });
    expect(refetch).toBe(true);
    expect(state.lesson.seq).toBe(5);
  });
  it('a hand changes nothing on a student screen', () => {
    const { refetch } = applyMessage(st(), { l: 'L', s: 5, t: 'hand' });
    expect(refetch).toBe(false);
  });
  it('the teacher reads hands and control again, and applies code only while a student writes', () => {
    expect(teacherMessageMode({ t: 'hand' }, st())).toBe('refetch');
    expect(teacherMessageMode({ t: 'ctl' }, st())).toBe('refetch');
    expect(teacherMessageMode({ t: 'code' }, st())).toBe('ignore');
    expect(teacherMessageMode({ t: 'code' }, st({ u: 's1' }))).toBe('apply');
    expect(teacherMessageMode({ t: 'run' }, st({ u: 's1' }))).toBe('apply');
    expect(teacherMessageMode({ t: 'meta' }, st({ u: 's1' }))).toBe('ignore');
  });
});

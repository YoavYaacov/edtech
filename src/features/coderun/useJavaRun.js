import { useCallback, useEffect, useRef, useState } from 'react';
import { startJava } from './cheerpjRunner';

// One Java program run in the browser (CheerpJ), as a terminal: the program's output and the typed input share one
// transcript, and a Scanner read waits until a line is sent. Used by the assignment's RunPanel and by the live lesson.
// The hook never touches the code itself; it only runs what it is given.
//   phase: idle | starting | running | done      stage: 'load' | 'compile' while starting
//   lines: [{ kind: 'out' | 'in', text }]       result: the finished run's result (status, exception, ms…)
// onChange(snapshot) is called after every change, for a live lesson that sends the terminal to the class.
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export function useJavaRun({ start = startJava, onChange = null } = {}) {
  const [phase, setPhase] = useState('idle');
  const [stage, setStage] = useState(null);
  const [lines, setLines] = useState([]);
  const [waiting, setWaiting] = useState(false);
  const [result, setResult] = useState(null);
  const session = useRef(null);
  const runId = useRef(0);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  const append = useCallback((kind, text) => { if (text) setLines((cur) => [...cur, { kind, text }]); }, []);

  // leaving the screen ends a program that is still running
  useEffect(() => () => { runId.current += 1; session.current?.stop?.().catch(() => {}); }, []);
  useEffect(() => { changeRef.current?.({ phase, stage, lines, waiting, result }); }, [phase, stage, lines, waiting, result]);

  const run = useCallback(async (code) => {
    const id = runId.current + 1;
    runId.current = id;
    setLines([]); setResult(null); setWaiting(false);
    setPhase('starting'); setStage('compile');
    let s;
    try {
      s = await start(code, { onStage: setStage });
    } catch {
      if (runId.current === id) { setResult({ status: 'LOAD_FAILED', output: '' }); setPhase('done'); }
      return;
    }
    if (runId.current !== id) { s?.stop?.().catch(() => {}); return; }
    if (s.result) { setResult(s.result); setPhase('done'); return; }
    session.current = s;
    setPhase('running');
    try {
      for (;;) {
        const r = await s.poll();
        if (runId.current !== id) return;
        append('out', r.chunk);
        if (r.state === 'DONE') { setResult(r); break; }
        setWaiting(r.state === 'WAITING');
        await sleep(r.state === 'WAITING' ? 150 : 100);
      }
    } catch {
      if (runId.current === id) setResult({ status: 'INTERNAL', output: '' });
    }
    if (runId.current === id) { session.current = null; setWaiting(false); setPhase('done'); }
  }, [start, append]);

  const stop = useCallback(async () => {
    const s = session.current;
    runId.current += 1;
    session.current = null;
    setWaiting(false);
    setResult({ status: 'STOPPED', output: '' });
    setPhase('done');
    try { await s?.stop(); } catch { /* already over */ }
  }, []);

  const send = useCallback((typed) => {
    const s = session.current;
    if (!s) return;
    append('in', `${typed}\n`);
    s.feed(typed).catch(() => {});
  }, [append]);

  const clear = useCallback(() => { setResult(null); setLines([]); setPhase('idle'); }, []);

  return { phase, stage, lines, waiting, result, run, stop, send, clear };
}

// what the terminal shows: a result that finished at once (compile error) carries its text in output;
// a terminal run streamed it into lines
export function shownLines(lines, result) {
  if (lines.length) return lines;
  return result?.output && result?.status !== 'INTERNAL' ? [{ kind: 'out', text: result.output }] : [];
}

// the time the computer worked (compile + run), never the time the program waited for typing
export function workMs(result) {
  if (!result) return 0;
  return result.compileMs != null ? result.compileMs + (result.runMs ?? 0) : result.ms ?? 0;
}

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bug, CheckCircle2, Clock, Play, Puzzle, Square, WifiOff, X } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import { codeRun as t } from '../../i18n/he';
import { RUN_TIMEOUT_MS, startJava } from './cheerpjRunner';
import styles from './RunPanel.module.css';

// Run button + a terminal under a Java code answer: the program's output and the student's input share one window,
// and a Scanner read waits until the student types a line and presses Enter, like a console.
// Shown only when the teacher allowed running for the assignment (assignments.allow_code_run).
// The panel never changes the answer itself: autosave and the copy-signals see exactly what they saw before.
const ICONS = { OK: CheckCircle2, COMPILE_ERROR: AlertTriangle, RUNTIME_ERROR: Bug, TIMEOUT: Clock, STOPPED: Square, NO_MAIN: Puzzle, NO_COMPILER: WifiOff, INTERNAL: WifiOff, LOAD_FAILED: WifiOff };
const TONES = { OK: 'sky', COMPILE_ERROR: 'peach', RUNTIME_ERROR: 'rose', TIMEOUT: 'butter', STOPPED: 'neutral', NO_MAIN: 'lavender', NO_COMPILER: 'neutral', INTERNAL: 'neutral', LOAD_FAILED: 'neutral' };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export default function RunPanel({ code, start = startJava }) {
  const [phase, setPhase] = useState('idle'); // idle | starting | running | done
  const [stage, setStage] = useState(null); // 'load' | 'compile' while starting
  const [lines, setLines] = useState([]); // terminal transcript: { kind: 'out' | 'in', text }
  const [waiting, setWaiting] = useState(false);
  const [result, setResult] = useState(null);
  const [typed, setTyped] = useState('');
  const session = useRef(null);
  const runId = useRef(0);
  const inputRef = useRef(null);
  const screenRef = useRef(null);

  const append = (kind, text) => { if (text) setLines((cur) => [...cur, { kind, text }]); };

  // leaving the question (or the page) ends a program that is still running
  useEffect(() => () => { runId.current += 1; session.current?.stop?.().catch(() => {}); }, []);
  useEffect(() => { if (waiting) inputRef.current?.focus({ preventScroll: true }); }, [waiting]);
  useEffect(() => { const el = screenRef.current; if (el) el.scrollTop = el.scrollHeight; }, [lines, waiting]);

  async function onRun() {
    const id = runId.current + 1;
    runId.current = id;
    setLines([]); setResult(null); setWaiting(false); setTyped('');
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
  }

  async function onStop() {
    const s = session.current;
    runId.current += 1;
    session.current = null;
    setWaiting(false);
    setResult({ status: 'STOPPED', output: '' });
    setPhase('done');
    try { await s?.stop(); } catch { /* already over */ }
  }

  function onSend(e) {
    e.preventDefault();
    const s = session.current;
    if (!s) return;
    append('in', `${typed}\n`);
    s.feed(typed).catch(() => {});
    setTyped('');
  }

  const busy = phase === 'starting';
  const running = phase === 'running';
  const status = result?.status;
  const Icon = status ? ICONS[status] ?? WifiOff : null;
  const note = !result ? null
    : status === 'LOAD_FAILED' || status === 'INTERNAL' || status === 'NO_COMPILER' ? t.failed
    : status === 'TIMEOUT' ? t.timeout(RUN_TIMEOUT_MS / 1000)
    : status === 'NO_MAIN' ? t.noMain
    : null;
  // a result that finished at once (compile error) carries its text in output; a terminal run streamed it into lines
  const shown = lines.length ? lines : result?.output && status !== 'INTERNAL' ? [{ kind: 'out', text: result.output }] : [];
  const showScreen = running || shown.length > 0 || !!result?.exception;
  // the time the computer worked (compile + run), never the time the program waited for the student's typing
  const workMs = result?.compileMs != null ? result.compileMs + (result.runMs ?? 0) : result?.ms ?? 0;

  return (
    <div className={styles.panel}>
      <div className={styles.bar}>
        {running
          ? <IconButton icon={Square} variant="secondary" label={t.stop} onClick={onStop} data-testid="stop-code" />
          : <IconButton icon={Play} variant="primary" label={busy ? t.running : t.run} loading={busy} onClick={onRun} data-testid="run-code" />}
        {busy && <span className={styles.stage} role="status" aria-live="polite">{stage === 'load' ? t.loading : t.compiling}</span>}
      </div>

      {(running || result) && (
        <section className={styles.out} data-tone={running ? 'neutral' : TONES[status] ?? 'neutral'} aria-live="polite">
          <header className={styles.outHead}>
            <span className={styles.outTitle}>
              {running ? <span className={styles.dot} data-waiting={waiting || undefined} aria-hidden="true" /> : <Icon size={16} aria-hidden="true" />}
              {running ? (waiting ? t.waiting : t.runningNow) : t.status[status] ?? t.status.INTERNAL}
            </span>
            {!running && workMs > 0 && <span className={styles.muted} title={result.compileMs ? `javac ${result.compileMs}ms · run ${result.runMs ?? 0}ms` : undefined}>{t.took((workMs / 1000).toFixed(1))}</span>}
            {!running && <IconButton icon={X} label={t.close} onClick={() => { setResult(null); setLines([]); setPhase('idle'); }} />}
          </header>
          {note && <p className={styles.note}>{note}</p>}
          {showScreen && (
            <div className={styles.screen} ref={screenRef} dir="ltr" onClick={() => inputRef.current?.focus({ preventScroll: true })}>
              <pre className={styles.pre}>
                {shown.map((l, i) => <span key={i} className={l.kind === 'in' ? styles.typed : undefined}>{l.text}</span>)}
                {result?.exception && <span className={styles.err}>{`${shown.length && !shown[shown.length - 1].text.endsWith('\n') ? '\n' : ''}${result.exception}`}</span>}
                {/* the input line sits right after the program's last output, like a console cursor */}
                {running && (
                  <input ref={inputRef} className={styles.input} dir="auto" value={typed} onChange={(e) => setTyped(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') onSend(e); }} style={{ width: `${Math.max(typed.length + 2, 6)}ch` }}
                    aria-label={t.inputLabel} autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} enterKeyHint="send" />
                )}
              </pre>
            </div>
          )}
          {!running && status === 'OK' && !shown.length && <p className={styles.muted}>{t.empty}</p>}
          {result?.truncated && <p className={styles.muted}>{t.truncated}</p>}
          {result?.wrapped && status === 'COMPILE_ERROR' && <p className={styles.muted}>{t.wrapped}</p>}
          {status === 'INTERNAL' && result?.output?.trim() && (
            <details className={styles.muted}><summary>{t.details}</summary><pre className={styles.pre} dir="ltr">{result.output}</pre></details>
          )}
        </section>
      )}
    </div>
  );
}

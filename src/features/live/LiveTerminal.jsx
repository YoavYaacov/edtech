import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bug, CheckCircle2, Clock, Puzzle, Square, TerminalSquare, WifiOff } from 'lucide-react';
import { codeRun as rt, live as t } from '../../i18n/he';
import styles from './live.module.css';

// The terminal under the live lesson's editor: output and typed input in one window (like the assignment's RunPanel,
// whose run logic it shares). The teacher types input here while the program waits; students see the same transcript.
// state: 'idle' | 'starting' | 'running' | 'waiting' | 'done'. status: the finished run's status. A head row holds
// the Run button and the size controls (passed in as children), so it stays in one fixed place.
const ICONS = { OK: CheckCircle2, COMPILE_ERROR: AlertTriangle, RUNTIME_ERROR: Bug, TIMEOUT: Clock, STOPPED: Square, NO_MAIN: Puzzle };
const TONES = { OK: 'sky', COMPILE_ERROR: 'peach', RUNTIME_ERROR: 'rose', TIMEOUT: 'butter', STOPPED: 'neutral', NO_MAIN: 'lavender' };

export default function LiveTerminal({ lines, state = 'idle', status = null, exception = null, ms = null, cut = false, stale = false,
  canInput = false, onSend = null, fontSize = 14, collapsed = false, lead = null, children }) {
  const [typed, setTyped] = useState('');
  const screen = useRef(null);
  const input = useRef(null);
  const waiting = state === 'waiting';
  const running = state === 'running' || waiting;
  useEffect(() => { const el = screen.current; if (el) el.scrollTop = el.scrollHeight; }, [lines, state, exception]);
  useEffect(() => { if (waiting && canInput) input.current?.focus({ preventScroll: true }); }, [waiting, canInput]);
  const done = state === 'done' && status;
  const Icon = done ? ICONS[status] ?? WifiOff : TerminalSquare;
  const tone = running || state === 'starting' ? 'neutral' : done ? TONES[status] ?? 'neutral' : 'neutral';
  const label = state === 'starting' ? t.runState.starting : running ? t.runState[waiting ? 'waiting' : 'running']
    : done ? rt.status[status] ?? rt.status.INTERNAL : t.terminal;
  const last = lines.length ? lines[lines.length - 1].text : '';
  return (
    <section className={styles.term} data-tone={tone} data-collapsed={collapsed || undefined} aria-label={t.terminal}>
      <header className={styles.termHead}>
        {lead}
        <span className={styles.termTitle} aria-live="polite">
          {running || state === 'starting' ? <span className={styles.runDot} data-waiting={waiting || undefined} aria-hidden="true" /> : <Icon size={16} aria-hidden="true" />}
          <span>{label}</span>
          {done && ms > 0 && <span className={styles.muted}>{rt.took((ms / 1000).toFixed(1))}</span>}
          {stale && <span className={styles.stale}>{t.oldRun}</span>}
        </span>
        {children}
      </header>
      {!collapsed && (
        <div className={styles.screen} ref={screen} dir="ltr" style={{ fontSize: `${fontSize}px` }}
          onClick={() => input.current?.focus({ preventScroll: true })}>
          <pre className={styles.pre}>
            {lines.map((l, i) => <span key={i} className={l.kind === 'in' ? styles.typed : undefined}>{l.text}</span>)}
            {exception && <span className={styles.err}>{`${last && !last.endsWith('\n') ? '\n' : ''}${exception}`}</span>}
            {running && canInput && (
              <input ref={input} className={styles.input} dir="auto" value={typed} onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSend?.(typed); setTyped(''); } }}
                style={{ width: `${Math.max(typed.length + 2, 6)}ch` }} aria-label={rt.inputLabel}
                autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} enterKeyHint="send" />
            )}
            {running && !canInput && waiting && <span className={styles.caret} aria-hidden="true">▍</span>}
          </pre>
          {state === 'idle' && !lines.length && <p className={styles.empty}>{t.noRunYet}</p>}
          {done && status === 'OK' && !lines.length && !exception && <p className={styles.empty}>{rt.empty}</p>}
          {done && status === 'NO_MAIN' && <p className={styles.empty}>{rt.noMain}</p>}
          {done && status === 'TIMEOUT' && <p className={styles.empty}>{rt.timeout(5)}</p>}
          {cut && <p className={styles.empty}>{t.cutNote}</p>}
        </div>
      )}
    </section>
  );
}

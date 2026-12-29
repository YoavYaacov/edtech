import { useState } from 'react';
import { AlertTriangle, Bug, CheckCircle2, Clock, Keyboard, Play, Puzzle, WifiOff, X } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import { codeRun as t } from '../../i18n/he';
import { RUN_TIMEOUT_MS, runJava } from './cheerpjRunner';
import styles from './RunPanel.module.css';

// Run button + optional input box + output, under a Java code answer.
// Shown only when the teacher allowed running for the assignment (assignments.allow_code_run).
// The panel never changes the answer itself: autosave and the copy-signals see exactly what they saw before.
const ICONS = { OK: CheckCircle2, COMPILE_ERROR: AlertTriangle, RUNTIME_ERROR: Bug, TIMEOUT: Clock, NO_MAIN: Puzzle, NO_COMPILER: WifiOff, INTERNAL: WifiOff, LOAD_FAILED: WifiOff };
const TONES = { OK: 'sky', COMPILE_ERROR: 'peach', RUNTIME_ERROR: 'rose', TIMEOUT: 'butter', NO_MAIN: 'lavender', NO_COMPILER: 'neutral', INTERNAL: 'neutral', LOAD_FAILED: 'neutral' };

export default function RunPanel({ code, run = runJava }) {
  const [input, setInput] = useState('');
  const [showInput, setShowInput] = useState(false);
  const [stage, setStage] = useState(null); // null | 'load' | 'compile'
  const [result, setResult] = useState(null);

  async function onRun() {
    setStage('compile');
    try {
      const r = await run(code, input, { onStage: setStage });
      setResult(r);
      if (r.needsInput) setShowInput(true);
    } catch {
      setResult({ status: 'LOAD_FAILED', output: '' });
    } finally {
      setStage(null);
    }
  }

  const busy = stage !== null;
  const Icon = result ? ICONS[result.status] ?? WifiOff : null;
  const note = !result ? null
    : result.status === 'LOAD_FAILED' || result.status === 'INTERNAL' || result.status === 'NO_COMPILER' ? t.failed
    : result.status === 'TIMEOUT' ? t.timeout(RUN_TIMEOUT_MS / 1000)
    : result.status === 'NO_MAIN' ? t.noMain
    : result.needsInput ? t.needsInput
    : null;
  const shownText = result ? [result.output, result.exception].filter((x) => x && x.trim()).join(result.output?.endsWith('\n') ? '' : '\n') : '';

  return (
    <div className={styles.panel}>
      <div className={styles.bar}>
        <IconButton icon={Play} variant="primary" label={busy ? t.running : t.run} loading={busy} onClick={onRun} data-testid="run-code" />
        <IconButton icon={Keyboard} label={t.input} aria-pressed={showInput} className={showInput ? styles.on : ''} onClick={() => setShowInput((v) => !v)} />
        {busy && <span className={styles.stage} role="status" aria-live="polite">{stage === 'load' ? t.loading : t.compiling}</span>}
      </div>

      {showInput && (
        <label className={styles.inputWrap}>
          <span className={styles.inputLabel}>{t.inputLabel}</span>
          <textarea className={styles.input} dir="ltr" rows={3} spellCheck={false} autoCapitalize="off" autoCorrect="off"
            value={input} onChange={(e) => setInput(e.target.value)} />
        </label>
      )}

      {result && !busy && (
        <section className={styles.out} data-tone={TONES[result.status] ?? 'neutral'} aria-live="polite">
          <header className={styles.outHead}>
            <span className={styles.outTitle}><Icon size={16} aria-hidden="true" />{t.status[result.status] ?? t.status.INTERNAL}</span>
            {result.ms > 0 && <span className={styles.muted} title={result.compileMs ? `javac ${result.compileMs}ms · run ${result.runMs ?? 0}ms` : undefined}>{t.took((result.ms / 1000).toFixed(1))}</span>}
            <IconButton icon={X} label={t.close} className={styles.close} onClick={() => setResult(null)} />
          </header>
          {note && <p className={styles.note}>{note}</p>}
          {['OK', 'COMPILE_ERROR', 'RUNTIME_ERROR', 'TIMEOUT'].includes(result.status) && (
            shownText ? <pre className={styles.pre} dir="ltr">{shownText}</pre>
              : result.status === 'OK' && <p className={styles.muted}>{t.empty}</p>
          )}
          {result.status === 'INTERNAL' && result.output?.trim() && (
            <details className={styles.muted}><summary>{t.details}</summary><pre className={styles.pre} dir="ltr">{result.output}</pre></details>
          )}
          {result.truncated && <p className={styles.muted}>{t.truncated}</p>}
          {result.wrapped && result.status === 'COMPILE_ERROR' && <p className={styles.muted}>{t.wrapped}</p>}
        </section>
      )}
    </div>
  );
}

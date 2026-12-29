// Runs a student's Java program in the browser with CheerpJ (a Java virtual machine in WebAssembly).
// Nothing is sent to a server of ours or anyone's: the code is compiled and run on the student's own device.
// CheerpJ is loaded only when the student presses Run for the first time (it is large), from the CheerpJ CDN,
// under its free Community licence for educational use (https://cheerpj.com/docs/licensing).
import { parsePoll, parseRunResult, parseStart, prepareJava } from './javaSource';

export const CHEERPJ_LOADER = 'https://cjrtnc.leaningtech.com/5.1/loader.js';
// versioned name (tools/java-runner/build.sh): a new runner never meets an old cached copy
const RUNNER_JAR = '/app/java/hevanti-runner-6.jar';
export const RUN_TIMEOUT_MS = 5000;

let ready = null; // one shared promise: loading + init happen once per page
let runnerClass = null; // library mode: the runner class, loaded once and kept warm
let terminalClass = null; // library mode: the interactive (terminal) session class
let queue = Promise.resolve(); // runs never overlap (one JVM, one System.in/out)
let seq = 0;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (typeof window.cheerpjInit === 'function') { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('cheerpj_load_failed'));
    document.head.appendChild(s);
  });
}

export function ensureCheerpJ() {
  if (!ready) {
    ready = (async () => {
      await loadScript(CHEERPJ_LOADER);
      // status "none": no CheerpJ splash over our page; we show our own loading state
      await window.cheerpjInit({ version: 17, status: 'none' });
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

export const isCheerpJLoaded = () => ready !== null;

// Returns { status, output, exception, truncated, needsInput, fileName, wrapped, ms }.
// onStage('load' | 'compile') lets the panel say what is happening.
export function runJava(code, input = '', { onStage } = {}) {
  const job = queue.then(async () => {
    const t0 = performance.now();
    const prep = prepareJava(code);
    if (!prep.hasMain) return { status: 'NO_MAIN', output: '', exception: null, truncated: false, needsInput: false, ...pick(prep), ms: 0 };
    const first = !window.cheerpjRunMain;
    onStage?.(first ? 'load' : 'compile');
    await ensureCheerpJ();
    onStage?.('compile');
    seq += 1;
    const id = `${Date.now().toString(36)}${seq}`;
    const out = `/files/hv/${id}`;
    const stdin = input.endsWith('\n') || !input ? input : `${input}\n`;
    let raw = null;
    // library mode first: the JVM and javac stay warm between runs and the result comes back as a string
    try {
      if (!runnerClass && typeof window.cheerpjRunLibrary === 'function') {
        const lib = await window.cheerpjRunLibrary(RUNNER_JAR);
        runnerClass = await lib.HevantiRunner;
      }
      if (runnerClass) raw = String(await runnerClass.runJob(prep.source, stdin, out, prep.fileName, prep.mainClass, RUN_TIMEOUT_MS));
    } catch {
      runnerClass = null;
      raw = null;
    }
    if (raw === null) {
      // fallback: one main() call per run; the code and the input go in as arguments, the result is read back from /files/
      await window.cheerpjRunMain('HevantiRunner', RUNNER_JAR, prep.source, stdin, out, prep.fileName, prep.mainClass, String(RUN_TIMEOUT_MS));
      try {
        raw = await (await window.cjFileBlob(`${out}/result.txt`)).text();
      } catch {
        raw = 'INTERNAL\n';
      }
    }
    return { ...parseRunResult(raw), ...pick(prep), ms: Math.round(performance.now() - t0) };
  });
  queue = job.catch(() => {});
  return job;
}

const pick = (p) => ({ fileName: p.fileName, wrapped: p.wrapped });

// ---------- terminal mode: output and input in one window, a Scanner read waits for the student's line ----------
// startJava resolves to a session:
//   { result }                          finished at once (compile error, no main, or the non-interactive fallback)
//   { poll(), feed(line), stop() }      running; poll() -> { state: 'RUNNING' | 'WAITING' | 'DONE', chunk, ...result }
// The JVM stays loaded, so only the first run of a page pays for loading Java and warming up javac.
let active = null; // only one program runs at a time (one System.in / System.out)

async function loadTerminal() {
  if (terminalClass) return terminalClass;
  if (typeof window.cheerpjRunLibrary !== 'function') return null;
  const lib = await window.cheerpjRunLibrary(RUNNER_JAR);
  terminalClass = await lib.HevantiTerminal;
  return terminalClass;
}

export async function startJava(code, { onStage } = {}) {
  if (active) { try { await active.stop(); } catch { /* already over */ } }
  const t0 = performance.now();
  const prep = prepareJava(code);
  const extra = { fileName: prep.fileName, wrapped: prep.wrapped };
  if (!prep.hasMain) return { result: { status: 'NO_MAIN', output: '', exception: null, truncated: false, ...extra, ms: 0 } };
  onStage?.(window.cheerpjRunMain ? 'compile' : 'load');
  await ensureCheerpJ();
  onStage?.('compile');
  let T = null;
  try { T = await loadTerminal(); } catch { T = null; }
  if (!T) return { result: await runJava(code, '', {}) }; // no library mode: run once without input
  seq += 1;
  const out = `/files/hv/${Date.now().toString(36)}${seq}`;
  const started = String(await T.start(prep.source, out, prep.fileName, prep.mainClass, RUN_TIMEOUT_MS));
  const first = parseStart(started);
  if (first.finished) return { result: { ...first.result, ...extra, ms: Math.round(performance.now() - t0) } };
  const session = {
    async poll() {
      const r = parsePoll(String(await T.poll()));
      if (r.state === 'DONE') { if (active === session) active = null; return { ...r, ...extra, ms: Math.round(performance.now() - t0) }; }
      return r;
    },
    async feed(line) { await T.feed(line); },
    async stop() { if (active === session) active = null; await T.stop(); },
  };
  active = session;
  return session;
}

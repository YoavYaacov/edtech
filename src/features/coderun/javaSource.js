// Prepares a student's Java answer for compiling, and reads the runner's result back.
// Pure functions (no browser, no CheerpJ), so they are unit-tested on their own.

// Code with comments, string and char literals blanked out (same length, line breaks kept),
// so a word inside a comment or a string never counts as a class or a main method.
export function stripCommentsAndStrings(code) {
  let out = '';
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    const d = code[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && code[i] !== '\n') { out += ' '; i += 1; }
    } else if (c === '/' && d === '*') {
      out += '  '; i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) { out += code[i] === '\n' ? '\n' : ' '; i += 1; }
      if (i < n) { out += '  '; i += 2; }
    } else if (c === '"' || c === "'") {
      const q = c;
      out += ' '; i += 1;
      while (i < n && code[i] !== q && code[i] !== '\n') {
        if (code[i] === '\\') { out += ' '; i += 1; }
        if (i < n) { out += ' '; i += 1; }
      }
      if (i < n && code[i] === q) { out += ' '; i += 1; }
    } else {
      out += c; i += 1;
    }
  }
  return out;
}

const TYPE_RE = /\b(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/g;

// What javac needs: the file name (the public class, else Main), the class whose main() runs, and the source itself.
// A bare answer with no class around it ("public static int sum(...) {...}" + a main) is wrapped in `public class Main {`
// on its own first code line, so every line number in an error still matches the line the student sees.
// Returns { source, fileName, mainClass, wrapped, hasMain }.
export function prepareJava(code) {
  const text = code.replace(/\r\n?/g, '\n');
  const clean = stripCommentsAndStrings(text);
  const pkg = /^\s*package\s+([\w.]+)\s*;/m.exec(clean)?.[1] ?? null;
  const types = [...clean.matchAll(TYPE_RE)].map((m) => ({ name: m[1], at: m.index }));
  const mainAt = clean.search(/\bstatic\s+void\s+main\s*\(|\bvoid\s+static\s+main\s*\(/);
  const hasMain = mainAt >= 0;

  if (types.length === 0) {
    // wrap: imports stay above the class line, the rest goes inside `public class Main { ... }`
    const lines = text.split('\n');
    const cleanLines = clean.split('\n');
    let first = cleanLines.findIndex((l) => l.trim() && !/^\s*(import|package)\b/.test(l));
    if (first < 0) first = lines.length - 1;
    lines[first] = `public class Main { ${lines[first]}`;
    const source = `${lines.join('\n')}\n}\n`;
    return { source, fileName: 'Main.java', mainClass: pkg ? `${pkg}.Main` : 'Main', wrapped: true, hasMain };
  }

  const publicType = /\bpublic\s+(?:(?:final|abstract|static|sealed|non-sealed|strictfp)\s+)*(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/.exec(clean)?.[1];
  // the class that holds main(): the last type declared before it (nested classes holding main are rare at this level)
  const owner = hasMain ? [...types].reverse().find((x) => x.at < mainAt)?.name ?? types[0].name : (publicType ?? types[0].name);
  const fileName = `${publicType ?? owner}.java`;
  return { source: text, fileName, mainClass: pkg ? `${pkg}.${owner}` : owner, wrapped: false, hasMain };
}

// result.txt: first line is the status, then the output. A runtime error appends "[EXCEPTION]" and the trimmed trace.
export const RUN_STATUSES = ['OK', 'COMPILE_ERROR', 'RUNTIME_ERROR', 'TIMEOUT', 'STOPPED', 'NO_MAIN', 'NO_COMPILER', 'INTERNAL'];

export function parseRunResult(raw) {
  const text = (raw ?? '').replace(/\r\n?/g, '\n');
  const nl = text.indexOf('\n');
  // "STATUS compileMs runMs" (the times are optional)
  const [head, compileMs, runMs] = (nl < 0 ? text : text.slice(0, nl)).trim().split(/\s+/);
  const status = RUN_STATUSES.includes(head) ? head : 'INTERNAL';
  let body = nl < 0 ? '' : text.slice(nl + 1);
  let exception = null;
  const ex = body.indexOf('\n[EXCEPTION]\n');
  if (ex >= 0) { exception = body.slice(ex + '\n[EXCEPTION]\n'.length).trim(); body = body.slice(0, ex); }
  const truncated = /\n\[TRUNCATED\]$/.test(body);
  if (truncated) body = body.replace(/\n\[TRUNCATED\]$/, '');
  return { status, output: body, exception, truncated, compileMs: Number(compileMs) || null, runMs: Number(runMs) || null, needsInput: !!exception && /^java\.util\.NoSuchElementException/.test(exception) };
}

// Terminal mode (HevantiTerminal.start): "STARTED <compileMs>" means the program is running; anything else is a finished result.
export function parseStart(raw) {
  const text = raw ?? '';
  if (/^STARTED\b/.test(text)) return { finished: false, compileMs: Number(text.split(/\s+/)[1]) || null };
  return { finished: true, result: parseRunResult(text) };
}

// Terminal mode (HevantiTerminal.poll): "RUNNING\n<new output>", "WAITING\n<new output>" (the program waits for a line),
// or "DONE <STATUS> <compileMs> <runMs>\n<last output>[TRUNCATED][EXCEPTION ...]".
export function parsePoll(raw) {
  const text = (raw ?? '').replace(/\r\n?/g, '\n');
  const nl = text.indexOf('\n');
  const head = nl < 0 ? text : text.slice(0, nl);
  const body = nl < 0 ? '' : text.slice(nl + 1);
  if (head === 'RUNNING' || head === 'WAITING') return { state: head, chunk: body };
  if (head.startsWith('DONE ')) {
    const r = parseRunResult(`${head.slice(5)}\n${body}`);
    return { state: 'DONE', chunk: r.output, ...r };
  }
  return { state: 'DONE', chunk: '', ...parseRunResult('INTERNAL\n') };
}

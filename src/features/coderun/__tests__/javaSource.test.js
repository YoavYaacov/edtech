import { describe, expect, it } from 'vitest';
import { parseRunResult, prepareJava, stripCommentsAndStrings } from '../javaSource';

describe('prepareJava', () => {
  it('keeps a full program and finds its public class and main', () => {
    const code = 'import java.util.Scanner;\n\npublic class Main\n{\n    public static void main(String[] args)\n    {\n    }\n}\n';
    const p = prepareJava(code);
    expect(p).toMatchObject({ fileName: 'Main.java', mainClass: 'Main', wrapped: false, hasMain: true });
    expect(p.source).toBe(code);
  });

  it('uses the public class name for the file and the class holding main for the run', () => {
    const code = 'class Helper { static int f() { return 1; } }\npublic class Ex1 {\n  public static void main(String[] a) { }\n}\n';
    expect(prepareJava(code)).toMatchObject({ fileName: 'Ex1.java', mainClass: 'Ex1' });
  });

  it('ignores the words class and main inside comments and strings', () => {
    const code = '// class Fake\npublic class Real {\n  /* static void main( */\n  public static void main(String[] a) { System.out.println("class Nope"); }\n}\n';
    expect(prepareJava(code)).toMatchObject({ fileName: 'Real.java', mainClass: 'Real', hasMain: true });
  });

  it('wraps a bare answer in class Main on the same line, so error line numbers stay right', () => {
    const code = 'import java.util.*;\npublic static void main(String[] args) {\n  System.out.println(1);\n}\n';
    const p = prepareJava(code);
    expect(p).toMatchObject({ fileName: 'Main.java', mainClass: 'Main', wrapped: true, hasMain: true });
    const lines = p.source.split('\n');
    expect(lines[0]).toBe('import java.util.*;');
    expect(lines[1]).toBe('public class Main { public static void main(String[] args) {');
    expect(lines[2]).toBe('  System.out.println(1);');
    expect(p.source.trimEnd().endsWith('}')).toBe(true);
  });

  it('reports a method-only answer as having no main', () => {
    expect(prepareJava('public static int sum(int[] a) {\n  return 0;\n}\n').hasMain).toBe(false);
  });

  it('keeps the package in the class name', () => {
    expect(prepareJava('package ex;\npublic class A { public static void main(String[] a) {} }').mainClass).toBe('ex.A');
  });

  it('blanks comments and strings without moving lines', () => {
    const s = 'a // x\nb "q\\"z" c /* y\n z */ d';
    const out = stripCommentsAndStrings(s);
    expect(out.length).toBe(s.length);
    expect(out.split('\n').length).toBe(s.split('\n').length);
    expect(out).not.toMatch(/[xyzq]/);
  });
});

describe('parseRunResult', () => {
  it('reads a normal run', () => {
    expect(parseRunResult('OK\nסכום: 7\n')).toMatchObject({ status: 'OK', output: 'סכום: 7\n', exception: null, truncated: false });
  });
  it('separates the exception and flags missing input', () => {
    const r = parseRunResult('RUNTIME_ERROR\nstart\n\n[EXCEPTION]\njava.util.NoSuchElementException\n    at Main.main(Main.java:2)');
    expect(r.status).toBe('RUNTIME_ERROR');
    expect(r.output).toBe('start\n');
    expect(r.exception).toMatch(/^java\.util\.NoSuchElementException/);
    expect(r.needsInput).toBe(true);
  });
  it('marks a cut output', () => {
    expect(parseRunResult('OK\nx\nx\n[TRUNCATED]')).toMatchObject({ output: 'x\nx', truncated: true });
  });
  it('treats an unknown first line as an internal failure', () => {
    expect(parseRunResult('').status).toBe('INTERNAL');
    expect(parseRunResult('garbage').status).toBe('INTERNAL');
  });
});

describe('terminal protocol', () => {
  it('reads start', async () => {
    const { parseStart } = await import('../javaSource');
    expect(parseStart('STARTED 812')).toEqual({ finished: false, compileMs: 812 });
    expect(parseStart('COMPILE_ERROR 300 0\nMain.java:1: error')).toMatchObject({ finished: true, result: { status: 'COMPILE_ERROR' } });
  });
  it('reads poll states', async () => {
    const { parsePoll } = await import('../javaSource');
    expect(parsePoll('WAITING\nמספר: ')).toEqual({ state: 'WAITING', chunk: 'מספר: ' });
    expect(parsePoll('RUNNING\n')).toEqual({ state: 'RUNNING', chunk: '' });
    const done = parsePoll('DONE RUNTIME_ERROR 500 20\nx\n[EXCEPTION]\njava.lang.ArithmeticException: / by zero');
    expect(done).toMatchObject({ state: 'DONE', status: 'RUNTIME_ERROR', chunk: 'x', exception: 'java.lang.ArithmeticException: / by zero', compileMs: 500 });
    expect(parsePoll('DONE STOPPED 1 1\n')).toMatchObject({ state: 'DONE', status: 'STOPPED' });
  });
});

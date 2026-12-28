import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useState } from 'react';
import { FLUSH_EVERY_MS, SNAPSHOT_EVERY_MS, keptChars, useAnswerActivity } from '../useAnswerActivity';
import { recordCopy, squash } from '../../../lib/copyPrints';

const Q = 'כתוב תכנית הקולטת מספר.\n```java\nint a = 4, b = 8;\nSystem.out.println("Sum: " + a + b);\n```';
function Probe({ report, snapshot, enabled = true, onReady, initial = '' }) {
  const [value, setValue] = useState(initial);
  const a = useAnswerActivity({ aqId: 'q1', enabled, report, snapshot, value, questionText: Q });
  onReady?.({ ...a, setValue });
  return <textarea aria-label="answer" value={value} onChange={(e) => setValue(e.target.value)} onPaste={a.onPaste} />;
}
const paste = (el, text) => {
  const e = new Event('paste', { bubbles: true });
  e.clipboardData = { getData: () => text };
  el.dispatchEvent(e);
};
const zero = { active: 0, pastes: 0, chars: 0, max: 0, typed: 0, q: 0, app: 0, ec: 0, ech: 0, emax: 0, rc: 0, rmax: 0 };

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('useAnswerActivity (M15 + M18)', () => {
  it('reports the opening, then counts and lengths only — never the pasted text', async () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const report = vi.fn(async () => ({}));
    const { getByLabelText, unmount } = render(<Probe report={report} />);
    await act(async () => { await Promise.resolve(); });
    expect(report).toHaveBeenCalledWith({ aqId: 'q1', opened: true, ...zero, kept: null });
    paste(getByLabelText('answer'), 'secret code 123');
    paste(getByLabelText('answer'), 'ab');
    await act(async () => { vi.advanceTimersByTime(FLUSH_EVERY_MS); });
    const last = report.mock.calls.at(-1)[0];
    expect(last).toMatchObject({ opened: false, active: 60, pastes: 2, chars: 17, max: 15, ec: 2, ech: 17, emax: 15 });
    expect(JSON.stringify(report.mock.calls)).not.toContain('secret');
    unmount();
  });

  it('sorts pastes by source: the question, copied inside the app, outside', async () => {
    vi.useFakeTimers();
    const report = vi.fn(async () => ({}));
    recordCopy('Scanner reader = new Scanner(System.in);');
    const { getByLabelText } = render(<Probe report={report} />);
    await act(async () => { await Promise.resolve(); });
    const el = getByLabelText('answer');
    paste(el, 'int a = 4, b = 8;');                                // from the question
    paste(el, 'Scanner reader = new Scanner(System.in);');         // copied in a lesson / the board
    paste(el, 'if (n % 2 == 0) { System.out.println("Even"); }');  // from outside
    await act(async () => { vi.advanceTimersByTime(FLUSH_EVERY_MS); });
    expect(report.mock.calls.at(-1)[0]).toMatchObject({ pastes: 3, q: 17, app: 40, ec: 1, ech: 47, emax: 47 });
  });

  it('counts typed characters, not pasted ones', async () => {
    vi.useFakeTimers();
    let api;
    const report = vi.fn(async () => ({}));
    const { getByLabelText } = render(<Probe report={report} onReady={(a) => { api = a; }} />);
    await act(async () => { await Promise.resolve(); });
    act(() => api.setValue('int x = 5;'));                         // typed 10
    paste(getByLabelText('answer'), 'System.out.println(x);');     // pasted 22
    act(() => api.setValue('int x = 5;System.out.println(x);'));
    act(() => api.setValue('int x = 5;System.out.println(x);//'));  // typed 2
    await act(async () => { vi.advanceTimersByTime(FLUSH_EVERY_MS); });
    expect(report.mock.calls.at(-1)[0]).toMatchObject({ typed: 12, ech: 22 });
  });

  it('a paste right after coming back to the window is counted', async () => {
    vi.useFakeTimers();
    const report = vi.fn(async () => ({}));
    const { getByLabelText } = render(<Probe report={report} />);
    await act(async () => { await Promise.resolve(); });
    act(() => { window.dispatchEvent(new Event('focus')); });
    paste(getByLabelText('answer'), 'while (n > 0) { n = n / 10; count++; }');
    await act(async () => { vi.advanceTimersByTime(FLUSH_EVERY_MS); });
    expect(report.mock.calls.at(-1)[0]).toMatchObject({ rc: 1, rmax: 38 });
  });

  it('reports how much of an outside paste is still unchanged', () => {
    const lines = ['int n = reader.nextInt();', 'if (n > 9) count++;'].map(squash);
    expect(keptChars([lines], 'int n = reader.nextInt();\nif (n >= 10) count++;')).toBe(squash('int n = reader.nextInt();').length);
    expect(keptChars([], 'x')).toBeNull();
  });

  it('keeps a snapshot of the answer every 30 s, only when it changed', async () => {
    vi.useFakeTimers();
    let api;
    const snapshot = vi.fn(async () => ({}));
    render(<Probe report={vi.fn(async () => ({}))} snapshot={snapshot} onReady={(a) => { api = a; }} initial="start" />);
    await act(async () => { vi.advanceTimersByTime(SNAPSHOT_EVERY_MS); });
    expect(snapshot).not.toHaveBeenCalled();                      // nothing changed since the starter code
    act(() => api.setValue('start + more'));
    await act(async () => { vi.advanceTimersByTime(SNAPSHOT_EVERY_MS); });
    expect(snapshot).toHaveBeenCalledWith({ aqId: 'q1', content: 'start + more' });
    await act(async () => { vi.advanceTimersByTime(SNAPSHOT_EVERY_MS); });
    expect(snapshot).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the answer is read-only (submitted or closed)', async () => {
    vi.useFakeTimers();
    const report = vi.fn(async () => ({}));
    const snapshot = vi.fn(async () => ({}));
    const { getByLabelText } = render(<Probe report={report} snapshot={snapshot} enabled={false} />);
    paste(getByLabelText('answer'), 'x');
    await act(async () => { vi.advanceTimersByTime(FLUSH_EVERY_MS * 2); });
    expect(report).not.toHaveBeenCalled();
    expect(snapshot).not.toHaveBeenCalled();
  });

  it('a failed report never throws into the page', async () => {
    let api;
    const report = vi.fn(async () => { throw new Error('offline'); });
    render(<Probe report={report} onReady={(a) => { api = a; }} />);
    await act(async () => { await Promise.resolve(); });
    await expect(api.flush()).resolves.toBeUndefined();
  });
});

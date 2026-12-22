import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { FLUSH_EVERY_MS, useAnswerActivity } from '../useAnswerActivity';

function Probe({ report, enabled = true, onReady }) {
  const a = useAnswerActivity({ aqId: 'q1', enabled, report });
  onReady?.(a);
  return <textarea aria-label="answer" onPaste={a.onPaste} />;
}
const paste = (el, text) => {
  const e = new Event('paste', { bubbles: true });
  e.clipboardData = { getData: () => text };
  el.dispatchEvent(e);
};

afterEach(() => vi.useRealTimers());

describe('useAnswerActivity (M15)', () => {
  it('reports the opening, then counts and lengths only — never the pasted text', async () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const report = vi.fn(async () => ({}));
    const { getByLabelText, unmount } = render(<Probe report={report} />);
    await act(async () => { await Promise.resolve(); });
    expect(report).toHaveBeenCalledWith({ aqId: 'q1', opened: true, active: 0, pastes: 0, chars: 0, max: 0 });
    paste(getByLabelText('answer'), 'secret code 123');
    paste(getByLabelText('answer'), 'ab');
    await act(async () => { vi.advanceTimersByTime(FLUSH_EVERY_MS); });
    expect(report).toHaveBeenLastCalledWith({ aqId: 'q1', opened: false, active: 60, pastes: 2, chars: 17, max: 15 });
    expect(JSON.stringify(report.mock.calls)).not.toContain('secret');
    unmount();
  });

  it('does nothing when the answer is read-only (submitted or closed)', async () => {
    vi.useFakeTimers();
    const report = vi.fn(async () => ({}));
    const { getByLabelText } = render(<Probe report={report} enabled={false} />);
    paste(getByLabelText('answer'), 'x');
    await act(async () => { vi.advanceTimersByTime(FLUSH_EVERY_MS * 2); });
    expect(report).not.toHaveBeenCalled();
  });

  it('a failed report never throws into the page', async () => {
    let api;
    const report = vi.fn(async () => { throw new Error('offline'); });
    render(<Probe report={report} onReady={(a) => { api = a; }} />);
    await act(async () => { await Promise.resolve(); });
    await expect(api.flush()).resolves.toBeUndefined();
  });
});

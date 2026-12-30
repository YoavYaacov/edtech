import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RunPanel from '../RunPanel';

// A fake running program: prints a prompt, waits for one line, prints the answer, ends.
function fakeProgram() {
  const fed = [];
  let step = 0;
  const session = {
    poll: vi.fn(async () => {
      if (step === 0) { step = 1; return { state: 'WAITING', chunk: 'מספר: ' }; }
      if (step === 1) return fed.length ? (step = 2, { state: 'RUNNING', chunk: '' }) : { state: 'WAITING', chunk: '' };
      return { state: 'DONE', chunk: `כפול: ${Number(fed[0]) * 2}\n`, status: 'OK', output: '', exception: null, truncated: false, ms: 1200 };
    }),
    feed: vi.fn(async (line) => { fed.push(line); }),
    stop: vi.fn(async () => {}),
  };
  return { session, start: vi.fn(async () => session) };
}

describe('RunPanel (terminal)', () => {
  it('shows the prompt, takes a typed line in the same window and shows the rest of the output', async () => {
    const { session, start } = fakeProgram();
    render(<RunPanel code="CODE" start={start} />);
    await userEvent.click(screen.getByTestId('run-code'));
    const input = await screen.findByRole('textbox', { name: /קלט לתוכנית/ });
    await waitFor(() => expect(screen.getByText('מספר:', { exact: false })).toBeInTheDocument());
    expect(screen.getByText('התוכנית מחכה לקלט')).toBeInTheDocument();
    await userEvent.type(input, '21{Enter}');
    expect(session.feed).toHaveBeenCalledWith('21');
    await waitFor(() => expect(screen.getByText(/כפול: 42/)).toBeInTheDocument(), { timeout: 3000 });
    expect(screen.getByText('הפלט')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(start).toHaveBeenCalledWith('CODE', expect.any(Object));
  });

  it('has no separate keyboard button any more', () => {
    render(<RunPanel code="x" start={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'קלט לתוכנית' })).toBeNull();
  });

  it('shows a compile error that came back at once', async () => {
    const start = vi.fn(async () => ({ result: { status: 'COMPILE_ERROR', output: "Main.java:3: error: ';' expected\n", exception: null, truncated: false, ms: 900 } }));
    render(<RunPanel code="x" start={start} />);
    await userEvent.click(screen.getByTestId('run-code'));
    await waitFor(() => expect(screen.getByText('שגיאת קומפילציה')).toBeInTheDocument());
    expect(screen.getByText(/expected/)).toBeInTheDocument();
  });

  it('stops a running program', async () => {
    const session = { poll: vi.fn(async () => ({ state: 'RUNNING', chunk: '' })), feed: vi.fn(), stop: vi.fn(async () => {}) };
    render(<RunPanel code="x" start={vi.fn(async () => session)} />);
    await userEvent.click(screen.getByTestId('run-code'));
    await userEvent.click(await screen.findByTestId('stop-code'));
    expect(session.stop).toHaveBeenCalled();
    expect(screen.getByText('עצרת את התוכנית')).toBeInTheDocument();
  });

  it('says so when the engine could not load', async () => {
    render(<RunPanel code="x" start={vi.fn(async () => { throw new Error('cheerpj_load_failed'); })} />);
    await userEvent.click(screen.getByTestId('run-code'));
    await waitFor(() => expect(screen.getByText(/לא הצלחתי להריץ/)).toBeInTheDocument());
  });
});

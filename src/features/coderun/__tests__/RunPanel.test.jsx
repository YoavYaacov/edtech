import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RunPanel from '../RunPanel';

describe('RunPanel', () => {
  it('runs the code with the typed input and shows the output', async () => {
    const run = vi.fn(async () => ({ status: 'OK', output: '9\n', exception: null, truncated: false, needsInput: false, ms: 1200 }));
    render(<RunPanel code="CODE" run={run} />);
    await userEvent.click(screen.getByRole('button', { name: 'קלט לתוכנית' }));
    await userEvent.type(screen.getByRole('textbox'), '4 5');
    await userEvent.click(screen.getByTestId('run-code'));
    await waitFor(() => expect(screen.getByText('הפלט')).toBeInTheDocument());
    expect(run).toHaveBeenCalledWith('CODE', '4 5', expect.any(Object));
    expect(screen.getByText('9')).toBeInTheDocument();
  });

  it('shows a compile error as text with its own icon title', async () => {
    const run = vi.fn(async () => ({ status: 'COMPILE_ERROR', output: 'Main.java:3: error: \';\' expected\n', exception: null, truncated: false, needsInput: false, ms: 900 }));
    render(<RunPanel code="x" run={run} />);
    await userEvent.click(screen.getByTestId('run-code'));
    await waitFor(() => expect(screen.getByText('שגיאת קומפילציה')).toBeInTheDocument());
    expect(screen.getByText(/expected/)).toBeInTheDocument();
  });

  it('opens the input box and explains when the program wanted input', async () => {
    const run = vi.fn(async () => ({ status: 'RUNTIME_ERROR', output: '', exception: 'java.util.NoSuchElementException', truncated: false, needsInput: true, ms: 800 }));
    render(<RunPanel code="x" run={run} />);
    await userEvent.click(screen.getByTestId('run-code'));
    await waitFor(() => expect(screen.getByText(/ביקשה קלט/)).toBeInTheDocument());
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('says so when the engine could not load', async () => {
    const run = vi.fn(async () => { throw new Error('cheerpj_load_failed'); });
    render(<RunPanel code="x" run={run} />);
    await userEvent.click(screen.getByTestId('run-code'));
    await waitFor(() => expect(screen.getByText(/לא הצלחתי להריץ/)).toBeInTheDocument());
  });
});

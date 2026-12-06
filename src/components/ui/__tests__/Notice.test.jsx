import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import Notice from '../Notice';

afterEach(() => vi.useRealTimers());

describe('Notice', () => {
  it('errors are announced as alerts and never disappear on their own', () => {
    vi.useFakeTimers();
    render(<Notice tone="error" autoHideMs={1000}>נכשל</Notice>);
    expect(screen.getByRole('alert')).toHaveTextContent('נכשל');
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
  it('short success feedback fades away after autoHideMs', () => {
    vi.useFakeTimers();
    render(<Notice tone="success" autoHideMs={1000}>נשמר</Notice>);
    expect(screen.getByRole('status')).toHaveTextContent('נשמר');
    act(() => { vi.advanceTimersByTime(1100); });
    expect(screen.queryByText('נשמר')).toBeNull();
  });
});

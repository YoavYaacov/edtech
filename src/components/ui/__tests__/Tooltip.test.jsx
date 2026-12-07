import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pencil } from 'lucide-react';
import IconButton from '../IconButton';

describe('Tooltip (portal)', () => {
  it('shows on hover inside document.body (outside an overflow:hidden parent) and hides on leave', () => {
    const { container } = render(<div style={{ overflow: 'hidden' }}><IconButton icon={Pencil} label="עריכה" /></div>);
    const b = screen.getByRole('button', { name: 'עריכה' });
    fireEvent.mouseEnter(b);
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toBe('עריכה');
    expect(container.contains(tip)).toBe(false);
    expect(tip.parentElement).toBe(document.body);
    fireEvent.mouseLeave(b);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
  it('shows on keyboard focus, hides on Escape and on click', async () => {
    render(<IconButton icon={Pencil} label="עריכה" />);
    const b = screen.getByRole('button', { name: 'עריכה' });
    await userEvent.tab();
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.keyDown(b, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseEnter(b);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.click(b);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
  it('shows on touch long-press only', () => {
    vi.useFakeTimers();
    render(<IconButton icon={Pencil} label="עריכה" />);
    const b = screen.getByRole('button', { name: 'עריכה' });
    fireEvent.touchStart(b); act(() => { vi.advanceTimersByTime(200); }); fireEvent.touchEnd(b);
    act(() => { vi.advanceTimersByTime(600); });
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.touchStart(b); act(() => { vi.advanceTimersByTime(500); });
    expect(screen.getByRole('tooltip')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.queryByRole('tooltip')).toBeNull();
    vi.useRealTimers();
  });
  it('renders inside the open modal dialog that holds the trigger', () => {
    render(<dialog open><IconButton icon={Pencil} label="סגירה" /></dialog>);
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'סגירה', hidden: true }));
    expect(screen.getByRole('tooltip', { hidden: true }).parentElement.tagName).toBe('DIALOG');
  });
  it('does not show when disabled', () => {
    render(<IconButton icon={Pencil} label="כבוי" disabled />);
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'כבוי' }));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

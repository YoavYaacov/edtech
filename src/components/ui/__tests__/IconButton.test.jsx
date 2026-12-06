import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Pencil, Trash2 } from 'lucide-react';
import IconButton from '../IconButton';
import ActionMenu from '../ActionMenu';

describe('IconButton', () => {
  it('has an accessible name, a tooltip text, and requires a label', () => {
    const onClick = vi.fn();
    render(<IconButton icon={Pencil} label="עריכה" onClick={onClick} />);
    const b = screen.getByRole('button', { name: 'עריכה' });
    expect(b.textContent).toBe(''); // the tooltip is rendered only on hover/focus (see Tooltip.test)
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalled();
    expect(() => render(<IconButton icon={Pencil} />)).toThrow();
  });
  it('renders a link when given `to`, and is not clickable when disabled', () => {
    render(<MemoryRouter><IconButton icon={Pencil} label="פתיחה" to="/x" /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'פתיחה' }).getAttribute('href')).toBe('/x');
    render(<IconButton icon={Pencil} label="כבוי" disabled />);
    expect((screen.getByRole('button', { name: 'כבוי' })).disabled).toBe(true);
  });
});

describe('ActionMenu', () => {
  it('opens, runs the chosen item, closes; Escape closes and returns focus', async () => {
    const del = vi.fn();
    render(<ActionMenu label="פעולות נוספות" items={[{ label: 'ארכיון', onSelect: vi.fn() }, { label: 'מחיקה', icon: Trash2, danger: true, onSelect: del }]} />);
    const trigger = screen.getByRole('button', { name: 'פעולות נוספות' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(trigger);
    expect(screen.getAllByRole('menuitem')).toHaveLength(2);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('menuitem', { name: 'מחיקה' }));
    expect(del).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import TextField from '../TextField';

describe('TextField password eye', () => {
  it('shows and hides what was typed', () => {
    render(<TextField label="סיסמה" type="password" dir="ltr" defaultValue="abc" />);
    const input = screen.getByLabelText('סיסמה');
    expect(input.getAttribute('type')).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'הצגת הסיסמה' }));
    expect(input.getAttribute('type')).toBe('text');
    const hide = screen.getByRole('button', { name: 'הסתרת הסיסמה' });
    expect(hide.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(hide);
    expect(input.getAttribute('type')).toBe('password');
    expect(input.value).toBe('abc');
  });
  it('other fields get no eye', () => {
    render(<TextField label="אימייל" type="email" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Select from '../Select';

describe('Select', () => {
  it('has its label as the accessible name and works as a native select', async () => {
    render(<Select label="יום" options={[{ value: 'a', label: 'ראשון' }, { value: 'b', label: 'שני' }]} defaultValue="a" />);
    const s = screen.getByRole('combobox', { name: 'יום' });
    await userEvent.selectOptions(s, 'b'); expect(s.value).toBe('b');
  });
  it('compact has no visible label but keeps it as aria-label', () => {
    render(<Select compact label="סטטוס" options={[{ value: 'x', label: 'X' }]} />);
    expect(screen.getByRole('combobox', { name: 'סטטוס' })).toBeTruthy(); expect(screen.queryByText('סטטוס')).toBeNull();
  });
  it('accepts option children and a placeholder', () => {
    render(<Select label="קורס" placeholder="בחירה"><option value="1">א</option></Select>);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['בחירה', 'א']);
  });
});

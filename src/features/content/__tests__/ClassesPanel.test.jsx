import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { MemoryRouter as Router } from 'react-router-dom';
const render = (ui) => rtlRender(<Router>{ui}</Router>);

const api = vi.hoisted(() => ({ createClass: vi.fn() }));
vi.mock('../contentApi', () => api);

import ClassesPanel from '../ClassesPanel';

const classes = [{ id: 'k1', title: 'כיתה א', members: [{ student_id: 's1' }, { student_id: 's2' }] }];
beforeEach(() => { window.sessionStorage.clear(); api.createClass.mockReset(); });

describe('ClassesPanel (course page)', () => {
  it('lists the classes as links to each class environment; nothing else is managed here', () => {
    render(<ClassesPanel courseId="c1" classes={classes} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /כיתות/ }));
    const link = screen.getByRole('link', { name: /כיתה א/ });
    expect(link.getAttribute('href')).toBe('/teacher/classes/k1');
    expect(screen.queryByText(/קישור הצטרפות/)).toBeNull();
  });
  it('creates a class from the icon button and reports the change', async () => {
    api.createClass.mockResolvedValue({ data: 'k9', error: null });
    const onChanged = vi.fn();
    render(<ClassesPanel courseId="c1" classes={classes} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'יצירת כיתה' }));
    fireEvent.change(screen.getByLabelText('שם כיתה חדשה'), { target: { value: 'כיתה ב' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'יצירת כיתה' })[0]);
    await waitFor(() => expect(api.createClass).toHaveBeenCalledWith('c1', 'כיתה ב'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});

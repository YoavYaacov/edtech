import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const ok = (data) => Promise.resolve({ data, error: null });
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 's1' } }) }));
vi.mock('../ActiveCourse', () => ({ useActiveCourse: () => ({ active: { id: 'c1' } }) }));
const T = (id, parent_id, title, position = 1) => ({ id, course_id: 'c1', parent_id, title, position, is_archived: false });
vi.mock('../studentApi', () => ({
  fetchLibrary: () => ok({ subjects: [{ id: 'c1', title: 'מדעי המחשב' }], statuses: new Map(),
    topics: [T('u', null, 'לולאות'), T('f', 'u', 'לולאת for', 1), T('w', 'u', 'לולאת while', 2), T('e', null, 'מערכים', 2)] }),
}));
vi.mock('../../lessons/lessonsApi', () => ({
  fetchStudentLessons: () => ok([
    { id: 'l1', title: 'למה צריך לולאות?', created_at: '1', course: { id: 'c1' }, topics: [{ topic_id: 'u' }] },
    { id: 'l2', title: 'מונים', created_at: '2', course: { id: 'c1' }, topics: [{ topic_id: 'u' }, { topic_id: 'f' }, { topic_id: 'w' }] },
    { id: 'l3', title: 'אחר', created_at: '3', course: { id: 'c2' }, topics: [] },
  ]),
}));
import LibraryPage from '../LibraryPage';

describe('Student library in the topic tree', () => {
  it('shows each lesson under every topic it belongs to, a unit-only lesson at the unit, and nothing from other subjects', async () => {
    render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    const unit = await screen.findByRole('button', { name: /לולאות/ });
    expect(unit.getAttribute('aria-expanded')).toBe('true');
    expect(within(screen.getByRole('region', { name: 'לולאת for' })).getByRole('link', { name: 'פתיחת השיעורון: מונים' }).getAttribute('href')).toBe('/student/lessons/l2');
    expect(within(screen.getByRole('region', { name: 'לולאת while' })).getByRole('link', { name: 'פתיחת השיעורון: מונים' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'פתיחת השיעורון: למה צריך לולאות?' })).toBeTruthy();
    expect(screen.queryByText('מערכים')).toBeNull(); // no lessons → not shown
    expect(screen.queryByText('אחר')).toBeNull();
    fireEvent.click(unit);
    expect(screen.queryByRole('link', { name: /מונים/ })).toBeNull();
  });
});

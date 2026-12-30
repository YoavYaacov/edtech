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
vi.mock('../../lessons/lessonViews', () => ({
  fetchMyLessonViews: () => ok(new Map([['l2', 'done']])),
  freshState: () => null,
}));
import LibraryPage from '../LibraryPage';

describe('Student library in the topic tree', () => {
  it('starts fully folded; opened, it shows each lesson once (several topics → tags) and nothing from other subjects', async () => {
    window.sessionStorage.clear();
    render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    const unit = await screen.findByRole('button', { name: /לולאות/ });
    expect(unit.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: /מונים/ })).toBeNull();
    fireEvent.click(unit);
    expect(unit.getAttribute('aria-expanded')).toBe('true');
    const counters = screen.getAllByRole('link', { name: 'פתיחת השיעורון: מונים (הושלם)' });
    expect(counters).toHaveLength(1);
    expect(counters[0].getAttribute('href')).toBe('/student/lessons/l2');
    expect(within(counters[0]).getByText('לולאת for')).toBeTruthy(); // its topics as tags
    expect(within(counters[0]).getByText('לולאת while')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'לולאת for' })).toBeNull(); // no tile left that only repeated it
    expect(screen.getByRole('link', { name: 'פתיחת השיעורון: למה צריך לולאות? (טרם נצפה)' })).toBeTruthy();
    expect(screen.queryByText('מערכים')).toBeNull(); // no lessons → not shown
    expect(screen.queryByText('אחר')).toBeNull();
    fireEvent.click(unit);
    expect(screen.queryByRole('link', { name: /מונים/ })).toBeNull();
  });

  it('shows each lesson\'s mark: not seen yet (play), completed (check) — M22', async () => {
    window.sessionStorage.clear();
    const { container } = render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /לולאות/ }));
    const done = screen.getByRole('link', { name: /מונים/ }).querySelector('[data-view]');
    const fresh = screen.getByRole('link', { name: /למה צריך לולאות/ }).querySelector('[data-view]');
    expect(done.getAttribute('data-view')).toBe('done');
    expect(fresh.getAttribute('data-view')).toBe('new');
    expect(container.querySelectorAll('.motion-done')).toHaveLength(0); // nothing changed in this tab: no animation
  });
});

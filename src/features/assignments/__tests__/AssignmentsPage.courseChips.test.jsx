import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const asg = (id, title, courseId, courseTitle) => ({ id, title, status: 'published', due_at: null, programming_language: null,
  course: { id: courseId, title: courseTitle, course_languages: [] }, assignment_students: [{ count: 0 }], assignment_questions: [{ count: 1 }] });
const rows = [asg('a1', 'לולאות', 'cs', 'מדעי המחשב'), asg('a2', 'סדרות', 'm5', 'מתמטיקה 571'), asg('a3', 'תנאים', 'cs', 'מדעי המחשב')];

vi.mock('../assignmentsApi', () => ({ fetchAssignments: vi.fn(async () => ({ data: rows, error: null })) }));
vi.mock('../../content/contentApi', async (orig) => ({
  courseLanguageList: (await orig()).courseLanguageList,
  fetchCourses: vi.fn(async () => ({ data: [
    { id: 'cs', title: 'מדעי המחשב', is_archived: false }, { id: 'm5', title: 'מתמטיקה 571', is_archived: false },
    { id: 'm4', title: 'מתמטיקה 471', is_archived: false }, { id: 'old', title: 'קורס ישן', is_archived: true },
  ], error: null })),
}));

import AssignmentsPage, { COURSE_CHOICE_KEY } from '../AssignmentsPage';

const renderPage = () => render(<MemoryRouter initialEntries={['/teacher/assignments']}><AssignmentsPage /></MemoryRouter>);
const titles = () => screen.queryAllByRole('listitem').map((li) => li.textContent);

describe('AssignmentsPage: course chips', () => {
  beforeEach(() => window.localStorage.clear());

  it('opens on the course of the newest assignment, with a chip per active course and "all"', async () => {
    renderPage();
    const group = await screen.findByRole('radiogroup', { name: 'קורס' });
    const chips = within(group).getAllByRole('radio');
    expect(chips.map((c) => c.textContent)).toEqual([
      expect.stringContaining('כל הקורסים'), expect.stringContaining('מדעי המחשב'), expect.stringContaining('מתמטיקה 571'), expect.stringContaining('מתמטיקה 471'),
    ]);
    expect(within(group).getByRole('radio', { name: /מדעי המחשב/ })).toHaveAttribute('aria-checked', 'true');
    expect(titles().join('|')).toMatch(/לולאות.*\|.*תנאים/);
    expect(titles().some((t) => t.includes('סדרות'))).toBe(false);
    expect(screen.getAllByRole('link', { name: 'מטלה חדשה' })[0]).toHaveAttribute('href', '/teacher/assignments/new?course=cs');
  });

  it('switches course, remembers the choice, and "all" shows everything', async () => {
    const user = userEvent.setup();
    const { unmount } = renderPage();
    await user.click(await screen.findByRole('radio', { name: /מתמטיקה 571/ }));
    expect(titles()).toEqual([expect.stringContaining('סדרות')]);
    expect(window.localStorage.getItem(COURSE_CHOICE_KEY)).toBe('m5');
    unmount();

    renderPage();
    expect(await screen.findByRole('radio', { name: /מתמטיקה 571/ })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('radio', { name: /כל הקורסים/ }));
    expect(screen.getAllByRole('button', { name: /מדעי המחשב|מתמטיקה 571/ }).length).toBeGreaterThan(0); // grouped by course
    expect(screen.getByRole('link', { name: 'מטלה חדשה' })).toHaveAttribute('href', '/teacher/assignments/new');
  });

  it('a course with no assignments shows an empty state with a new-assignment button for that course', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('radio', { name: /מתמטיקה 471/ }));
    expect(screen.getByText('אין עדיין מטלות בקורס הזה')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'מטלה חדשה' }).every((l) => l.getAttribute('href') === '/teacher/assignments/new?course=m4')).toBe(true);
  });
});

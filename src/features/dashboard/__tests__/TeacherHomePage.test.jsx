import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  fetchMyStudents: vi.fn(), fetchStudentCourses: vi.fn(), fetchStudentOpenAssignments: vi.fn(), fetchTeacherClasses: vi.fn(),
}));
vi.mock('../../students/studentsApi', () => ({
  fetchMyStudents: api.fetchMyStudents, fetchStudentCourses: api.fetchStudentCourses, fetchStudentOpenAssignments: api.fetchStudentOpenAssignments,
}));
vi.mock('../../classes/classesApi', () => ({ fetchTeacherClasses: api.fetchTeacherClasses }));
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'u1' }, profile: { full_name: 'דנה כהן' } }) }));

import TeacherHomePage from '../TeacherHomePage';

const ok = (data) => Promise.resolve({ data, error: null });
const stu = (id, name, status = 'active') => ({ status, student: { id, full_name: name } });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.fetchMyStudents.mockReturnValue(ok([stu('s1', 'נועה'), stu('s2', 'אורי'), stu('s3', 'גלי'), stu('s4', 'ארכיון', 'archived')]));
  api.fetchTeacherClasses.mockReturnValue(ok([{ id: 'k1', title: 'יא׳ 1', course_id: 'c1', course: { title: 'מתמטיקה' }, members: [{ student_id: 's1' }, { student_id: 's2' }] }]));
  api.fetchStudentCourses.mockReturnValue(ok([{ student_id: 's3', course: { id: 'c1', title: 'מתמטיקה', is_archived: false } }]));
  api.fetchStudentOpenAssignments.mockReturnValue(ok([{ student_id: 's3', assignment: { id: 'a1', title: 'סדרות', status: 'published' } }]));
});

const renderHome = () => render(<MemoryRouter><TeacherHomePage /></MemoryRouter>);

describe('TeacherHomePage', () => {
  it('has only two areas: my classes and my private students — nothing about TeacherApp, system counts or attention', async () => {
    renderHome();
    await screen.findByText('יא׳ 1');
    expect(screen.getByRole('region', { name: 'הכיתות שלי' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'התלמידים הפרטיים שלי' })).toBeTruthy();
    expect(screen.getAllByRole('region')).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/TeacherApp|דורש תשומת לב|שאלות|קורסים\b/);
  });
  it('class rows show only real data (name, subject, students) and link to the class and to a new assignment for its course', async () => {
    renderHome();
    const row = (await screen.findByText('יא׳ 1')).closest('li');
    expect(within(row).getByText('מתמטיקה · 2 תלמידים')).toBeTruthy();
    expect(within(row).getAllByRole('link').map((a) => a.getAttribute('href')))
      .toEqual(['/teacher/classes/k1', '/teacher/assignments/new?course=c1&class=k1']);
  });
  it('private students are active students who belong to no class, with their courses and open assignments', async () => {
    renderHome();
    const region = await screen.findByRole('region', { name: 'התלמידים הפרטיים שלי' });
    await waitFor(() => expect(within(region).getByText(/מטלה פתוחה אחת/)).toBeTruthy());
    expect(within(region).getByText('גלי')).toBeTruthy();
    expect(within(region).queryByText('נועה')).toBeNull();     // in a class
    expect(within(region).queryByText('ארכיון')).toBeNull();   // archived
    expect(within(region).getByText('מתמטיקה · מטלה פתוחה אחת')).toBeTruthy();
    expect(api.fetchStudentCourses).toHaveBeenCalledWith(['s3']);
    expect(within(region).getAllByRole('link').map((a) => a.getAttribute('href'))).toContain('/teacher/assignments/new?student=s3&course=c1');
    expect(within(region).getAllByRole('link').map((a) => a.getAttribute('href'))).toContain('/teacher/private/s3'); // the student's own page (M12)
  });
  it('says so plainly when there are no private students', async () => {
    api.fetchMyStudents.mockReturnValue(ok([stu('s1', 'נועה')]));
    renderHome();
    expect(await screen.findByText(/אין תלמידים פרטיים/)).toBeTruthy();
    expect(api.fetchStudentCourses).not.toHaveBeenCalled();
  });
  it('a failed class list shows an error with retry', async () => {
    api.fetchTeacherClasses.mockReturnValue(Promise.resolve({ data: null, error: { message: 'x' } }));
    renderHome();
    expect(await screen.findByRole('alert')).toHaveTextContent('לא הצלחנו לטעון.');
  });
  it('first run (no classes, no students) offers the invitation', async () => {
    api.fetchMyStudents.mockReturnValue(ok([]));
    api.fetchTeacherClasses.mockReturnValue(ok([]));
    renderHome();
    expect(await screen.findByText('בואו נתחיל')).toBeTruthy();
  });
});

describe('TeacherHomePage polish', () => {
  it('new-assignment actions are icon links with an accessible name and tooltip; no "no open assignments" filler', async () => {
    renderHome();
    await screen.findByText('יא׳ 1');
    const link = screen.getByRole('link', { name: 'מטלה חדשה — יא׳ 1' });
    expect(link.getAttribute('aria-label')).toBe('מטלה חדשה — יא׳ 1');
    expect(link.querySelector('svg')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/אין מטלות פתוחות/);
    const row = screen.getByText('גלי').closest('li');
    expect(await within(row).findByText(/מטלה פתוחה אחת/)).toBeTruthy();
  });
});

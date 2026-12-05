import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  fetchMyStudents: vi.fn(), fetchCourses: vi.fn(), fetchClasses: vi.fn(), fetchAssignments: vi.fn(),
  fetchReviewQueue: vi.fn(), fetchActiveQuestionCount: vi.fn(), taPending: vi.fn(),
}));
vi.mock('../../students/studentsApi', () => ({ fetchMyStudents: api.fetchMyStudents }));
vi.mock('../../content/contentApi', () => ({ fetchCourses: api.fetchCourses, fetchClasses: api.fetchClasses, courseLanguageList: () => [] }));
vi.mock('../../assignments/assignmentsApi', () => ({ fetchAssignments: api.fetchAssignments }));
vi.mock('../../review/reviewApi', () => ({ fetchReviewQueue: api.fetchReviewQueue }));
vi.mock('../../questions/questionsApi', () => ({ fetchActiveQuestionCount: api.fetchActiveQuestionCount }));
vi.mock('../../classes/classesApi', () => ({ taPending: api.taPending }));
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'u1' }, profile: { full_name: 'דנה כהן' } }) }));
vi.mock('../../assignments/AssignmentsPage', () => ({ statusTone: { draft: 'butter', published: 'mint', closed: 'neutral' } }));

import TeacherHomePage from '../TeacherHomePage';

const ok = (data) => Promise.resolve({ data, error: null });
const course = { id: 'c1', title: 'מתמטיקה', is_archived: false };
const asg = (id, title, status, n) => ({ id, title, status, due_at: null, course: { title: 'מתמטיקה' }, assignment_students: [{ count: n }] });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.fetchMyStudents.mockReturnValue(ok([{ status: 'active', student: { id: 's1', full_name: 'א' } }, { status: 'archived', student: { id: 's2', full_name: 'ב' } }]));
  api.fetchCourses.mockReturnValue(ok([course, { ...course, id: 'c2', is_archived: true }]));
  api.fetchClasses.mockReturnValue(ok([{ id: 'k1', title: 'יא׳ 1', members: [{ student_id: 's1' }, { student_id: 's2' }] }]));
  api.fetchAssignments.mockReturnValue(ok([asg('a1', 'סדרות', 'published', 5), asg('a2', 'הסתברות', 'draft', 0)]));
  api.fetchReviewQueue.mockReturnValue(ok([{ assignmentId: 'a1' }, { assignmentId: 'a1' }]));
  api.fetchActiveQuestionCount.mockReturnValue(ok(240));
  api.taPending.mockResolvedValue({ data: { ok: false }, error: null });
});

const renderHome = () => render(<MemoryRouter><TeacherHomePage /></MemoryRouter>);

describe('TeacherHomePage', () => {
  it('shows only figures derived from the existing data', async () => {
    renderHome();
    await screen.findByText('סדרות');
    const attention = screen.getByRole('region', { name: 'דורש תשומת לב' });
    expect(within(attention).getByText('2 הגשות ממתינות לבדיקה')).toBeInTheDocument();
    expect(within(attention).getByText('מטלה אחת בטיוטה, שטרם פורסמה')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('יא׳ 1')).toBeInTheDocument());
    expect(screen.getByText('מתמטיקה · 2 תלמידים')).toBeInTheDocument();
    const system = screen.getByRole('region', { name: 'במערכת' });
    expect(within(system).getByText('תלמיד אחד')).toBeInTheDocument();   // archived students are not counted
    expect(within(system).getByText('קורס אחד')).toBeInTheDocument();     // archived courses are not counted
    expect(within(system).getByText('240 שאלות')).toBeInTheDocument();
    expect(screen.getByText('2 לבדיקה')).toBeInTheDocument();             // pending reviews of that assignment
  });
  it('says plainly that nothing is waiting instead of inventing items', async () => {
    api.fetchReviewQueue.mockReturnValue(ok([]));
    api.fetchAssignments.mockReturnValue(ok([asg('a1', 'סדרות', 'published', 5)]));
    renderHome();
    expect(await screen.findByText('אין כרגע דבר שמחכה לך.')).toBeInTheDocument();
  });
  it('a failed section shows an error with retry and does not blank the rest of the page', async () => {
    api.fetchAssignments.mockReturnValue(Promise.resolve({ data: null, error: { message: 'x' } }));
    renderHome();
    expect(await screen.findByRole('alert')).toHaveTextContent('לא הצלחנו לטעון.');
    expect(screen.getByText('240 שאלות')).toBeInTheDocument();
  });
  it('first run (no students, no courses) offers the invitation', async () => {
    api.fetchMyStudents.mockReturnValue(ok([]));
    api.fetchCourses.mockReturnValue(ok([]));
    renderHome();
    expect(await screen.findByText('בואו נתחיל')).toBeInTheDocument();
  });
});

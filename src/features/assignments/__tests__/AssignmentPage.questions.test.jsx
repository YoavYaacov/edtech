import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const api = vi.hoisted(() => ({
  addAssignmentQuestion: vi.fn(), addRecipient: vi.fn(), deleteAssignment: vi.fn(), fetchAssignment: vi.fn(), fetchAssignmentQuestions: vi.fn(),
  fetchRecipients: vi.fn(), fetchAssignmentLanguageStatus: vi.fn(), publishAssignment: vi.fn(), removeAssignmentQuestion: vi.fn(), restoreAssignmentQuestion: vi.fn(),
  removeRecipient: vi.fn(), reorderAssignmentQuestions: vi.fn(), setAssignmentClosed: vi.fn(), unpublishAssignment: vi.fn(),
  updateAssignment: vi.fn(), updateAssignmentQuestion: vi.fn(), createAssignment: vi.fn(), fetchAssignments: vi.fn(),
  assignmentClonePreflight: vi.fn(), cloneAssignmentToLanguage: vi.fn(), fetchProgress: vi.fn(),
}));
vi.mock('../assignmentsApi', () => api);
vi.mock('../../content/contentApi', async () => ({
  courseLanguageList: (c) => (c?.programming_language ? [c.programming_language, ...(c.course_languages ?? []).map((x) => x.programming_language).filter((l) => l !== c.programming_language)] : []),
  fetchEnrollments: vi.fn(async () => ({ data: [], error: null })), fetchTopics: vi.fn(async () => ({ data: [], error: null })), fetchCourses: vi.fn(),
}));
vi.mock('../../questions/questionsApi', () => ({ fetchQuestions: vi.fn(async () => ({ data: [], error: null })) }));
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 't' } }) }));

import AssignmentPage from '../AssignmentPage';
import { ToastHost, dismissToast } from '../../../components/ui/Toast';

const assignment = (over = {}) => ({ id: 'a1', title: 'לולאות', status: 'draft', course_id: 'c1', programming_language: 'java', due_at: null, instructions_md: '',
  course: { title: 'Java', programming_language: 'java', course_languages: [{ programming_language: 'java' }, { programming_language: 'csharp' }] }, ...over });

function Where() { const l = useLocation(); return <div data-testid="loc">{l.pathname}</div>; }
const renderPage = () => render(
  <MemoryRouter initialEntries={['/teacher/assignments/a1']}>
    <Routes>
      <Route path="/teacher/assignments/:assignmentId" element={<><AssignmentPage /><Where /></>} />
      <Route path="/teacher/assignments" element={<Where />} />
      <Route path="*" element={<Where />} />
    </Routes>
    <ToastHost />
  </MemoryRouter>);

// jsdom has no <dialog>.showModal()/close(): emulate the open attribute the native element would set
HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  dismissToast();
  api.fetchAssignment.mockResolvedValue({ data: assignment(), error: null });
  api.fetchAssignmentQuestions.mockResolvedValue({ data: [], error: null });
  api.fetchRecipients.mockResolvedValue({ data: [], error: null });
  api.fetchAssignmentLanguageStatus.mockResolvedValue({ data: { language: 'java', items: [] }, error: null });
});


const published = [
  { id: 'aq1', question_id: 'q1', position: 1, title: 'מספר זוגי', body_md: 'כתבו תוכנית שקולטת **מספר** ומדפיסה אם הוא זוגי.', hint_count: 3, hint_policy: 'on_request', solution_policy: 'after_submit', question: null },
  { id: 'aq2', question_id: 'q2', position: 2, title: 'חקירה', body_md: 'נתונה הפונקציה.', hint_count: 0, hint_policy: 'on_request', solution_policy: 'locked', question: null },
  { id: 'aq2p1', parent_id: 'aq2', position: 0, part_label: null, body_md: 'מצאו נקודות קיצון.', hint_count: 2, hint_policy: 'on_request', solution_policy: 'locked' },
];

describe('28.12 — question text and compact hint/solution controls in the assignment page', () => {
  it('shows each question body (and its parts) under the title, rendered as Markdown', async () => {
    api.fetchAssignment.mockResolvedValue({ data: assignment({ status: 'published' }), error: null });
    api.fetchAssignmentQuestions.mockResolvedValue({ data: published, error: null });
    renderPage();
    expect(await screen.findByText('מספר', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByText('נתונה הפונקציה.')).toBeTruthy();
    expect(screen.getByText('סעיף א')).toBeTruthy();
    expect(screen.getByText('מצאו נקודות קיצון.')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull(); // the two big selects are gone
  });

  it('draft rows show the bank text; the hint control opens the same choices and saves the pick', async () => {
    api.fetchAssignmentQuestions.mockResolvedValue({ data: [
      { id: 'aq1', question_id: 'q1', position: 1, hint_policy: 'on_request', solution_policy: 'after_submit',
        question: { id: 'q1', title: 'מספר זוגי', body_md: 'גוף מהמאגר', status: 'ready', question_hints: [{ count: 3 }], question_parts: [] } }], error: null });
    api.updateAssignmentQuestion.mockResolvedValue({ error: null });
    renderPage();
    expect(await screen.findByText('גוף מהמאגר')).toBeTruthy();
    const hint = screen.getByRole('button', { name: 'רמזים (3 רמזים): התלמיד פותח בעצמו, לפי הסדר' });
    fireEvent.click(hint);
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitemradio', { name: 'התלמיד פותח בעצמו, לפי הסדר' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'נעולים' }));
    await waitFor(() => expect(api.updateAssignmentQuestion).toHaveBeenCalledWith('aq1', { hint_policy: 'locked' }));
    fireEvent.click(screen.getByRole('button', { name: 'פתרון: נפתח לתלמיד אחרי הגשה' }));
    expect(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'נעול' })).toHaveAttribute('aria-checked', 'false');
  });

  it('no hints: the hint control is disabled and says so', async () => {
    api.fetchAssignmentQuestions.mockResolvedValue({ data: [
      { id: 'aq1', question_id: 'q1', position: 1, hint_policy: 'on_request', solution_policy: 'after_submit',
        question: { id: 'q1', title: 'שאלה', body_md: 'טקסט', status: 'ready', question_hints: [{ count: 0 }] } }], error: null });
    renderPage();
    expect(await screen.findByRole('button', { name: 'רמזים: אין רמזים' })).toBeDisabled();
  });
});

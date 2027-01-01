import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// M16 (Yoav 23.12): an existing assignment can be sent to a class; members of a linked class show as reached "through the class".
const api = vi.hoisted(() => ({
  addAssignmentQuestion: vi.fn(), addRecipient: vi.fn(), deleteAssignment: vi.fn(), fetchAssignment: vi.fn(), fetchAssignmentQuestions: vi.fn(),
  fetchRecipients: vi.fn(), fetchAssignmentLanguageStatus: vi.fn(), publishAssignment: vi.fn(), removeAssignmentQuestion: vi.fn(), restoreAssignmentQuestion: vi.fn(),
  removeRecipient: vi.fn(), reorderAssignmentQuestions: vi.fn(), setAssignmentClosed: vi.fn(), unpublishAssignment: vi.fn(),
  updateAssignment: vi.fn(), updateAssignmentQuestion: vi.fn(), fetchAssignmentClasses: vi.fn(), assignClass: vi.fn(), unassignClass: vi.fn(),
  assignmentClonePreflight: vi.fn(), cloneAssignmentToLanguage: vi.fn(), fetchProgress: vi.fn(),
}));
vi.mock('../assignmentsApi', () => api);
vi.mock('../../content/contentApi', () => ({
  courseLanguageList: () => ['java'],
  fetchEnrollments: vi.fn(async () => ({ data: [{ student_id: 's1', programming_language: 'java', student: { id: 's1', full_name: 'נועה' } }], error: null })),
  fetchTopics: vi.fn(async () => ({ data: [], error: null })),
}));
vi.mock('../../lessons/lessonsApi', () => ({
  fetchClassesOf: vi.fn(async () => ({ data: [
    { id: 'k1', title: "מדעי המחשב י'", kind: 'class', members: [{ student_id: 's1' }] },
    { id: 'kp', title: 'פרטי', kind: 'personal', members: [] },
  ], error: null })),
}));
vi.mock('../../questions/questionsApi', () => ({ fetchQuestions: vi.fn(async () => ({ data: [], error: null })) }));
vi.mock('../ProgressPanel', () => ({ default: () => null }));
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 't' } }) }));

import AssignmentPage from '../AssignmentPage';

const renderPage = () => render(
  <MemoryRouter initialEntries={['/teacher/assignments/a1']}>
    <Routes><Route path="/teacher/assignments/:assignmentId" element={<AssignmentPage />} /></Routes>
  </MemoryRouter>);

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.fetchAssignment.mockResolvedValue({ data: { id: 'a1', title: 'חימום', status: 'draft', course_id: 'c1', programming_language: 'java', instructions_md: '', course: { title: 'CS' } }, error: null });
  api.fetchAssignmentQuestions.mockResolvedValue({ data: [], error: null });
  api.fetchRecipients.mockResolvedValue({ data: [], error: null });
  api.fetchAssignmentClasses.mockResolvedValue({ data: [], error: null });
  api.assignClass.mockResolvedValue({ data: { ok: true }, error: null });
  api.unassignClass.mockResolvedValue({ error: null });
});

describe('classes on the assignment page', () => {
  it('shows the regular classes only, and a tap sends the assignment to the class', async () => {
    renderPage();
    const chip = await screen.findByRole('button', { name: /מדעי המחשב י'/ });
    expect(screen.queryByRole('button', { name: /^פרטי/ })).toBeNull();
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chip);
    await waitFor(() => expect(api.assignClass).toHaveBeenCalledWith('a1', 'k1'));
  });

  it('a linked class is pressed; in a draft a second tap takes it back with its members', async () => {
    api.fetchAssignmentClasses.mockResolvedValue({ data: [{ class_id: 'k1' }], error: null });
    api.fetchRecipients.mockResolvedValue({ data: [{ student_id: 's1', student: { id: 's1', full_name: 'נועה' } }], error: null });
    renderPage();
    const chip = await screen.findByRole('button', { name: /מדעי המחשב י'/ });
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'תלמידים בודדים' }));
    expect(await screen.findByText('דרך הכיתה')).toBeInTheDocument();
    fireEvent.click(chip);
    await waitFor(() => expect(api.unassignClass).toHaveBeenCalledWith('a1', 'k1', ['s1'], []));
  });

  it('once published, a linked class stays (the chip is disabled)', async () => {
    api.fetchAssignment.mockResolvedValue({ data: { id: 'a1', title: 'חימום', status: 'published', course_id: 'c1', programming_language: 'java', instructions_md: '', course: { title: 'CS' } }, error: null });
    api.fetchAssignmentClasses.mockResolvedValue({ data: [{ class_id: 'k1' }], error: null });
    api.fetchProgress.mockResolvedValue({ data: [], error: null });
    renderPage();
    const chip = await screen.findByRole('button', { name: /מדעי המחשב י'/, hidden: true });
    expect(chip).toBeDisabled();
  });
});

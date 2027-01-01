import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const api = vi.hoisted(() => ({
  addAssignmentQuestion: vi.fn(), addRecipient: vi.fn(), deleteAssignment: vi.fn(), fetchAssignment: vi.fn(), fetchAssignmentQuestions: vi.fn(),
  fetchRecipients: vi.fn(), fetchAssignmentLanguageStatus: vi.fn(), publishAssignment: vi.fn(), removeAssignmentQuestion: vi.fn(), restoreAssignmentQuestion: vi.fn(),
  removeRecipient: vi.fn(), reorderAssignmentQuestions: vi.fn(), setAssignmentClosed: vi.fn(), unpublishAssignment: vi.fn(),
  updateAssignment: vi.fn(), updateAssignmentQuestion: vi.fn(), createAssignment: vi.fn(), fetchAssignments: vi.fn(),
  assignmentClonePreflight: vi.fn(), cloneAssignmentToLanguage: vi.fn(), fetchProgress: vi.fn(), fetchAssignmentClasses: vi.fn(),
}));
vi.mock('../assignmentsApi', () => api);
vi.mock('../../content/contentApi', async () => ({
  courseLanguageList: (c) => (c?.programming_language ? [c.programming_language] : []),
  fetchEnrollments: vi.fn(async () => ({ data: [], error: null })), fetchTopics: vi.fn(async () => ({ data: [], error: null })), fetchCourses: vi.fn(),
}));
vi.mock('../../lessons/lessonsApi', () => ({ fetchClassesOf: vi.fn(async () => ({ data: [], error: null })) }));
vi.mock('../../questions/questionsApi', () => ({ fetchQuestions: vi.fn(async () => ({ data: [], error: null })) }));
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 't' } }) }));

import AssignmentPage from '../AssignmentPage';

const draft = { id: 'a1', title: 'תרגול כיתה', status: 'draft', course_id: 'c1', programming_language: 'java', due_at: null, instructions_md: '',
  course: { title: 'Java', programming_language: 'java' } };
const row = (n, over = {}) => ({ id: `aq${n}`, question_id: `q${n}`, position: n, hint_policy: 'on_request', solution_policy: 'after_submit',
  question: { id: `q${n}`, title: `שאלה ${n}`, body_md: '', status: 'ready', question_hints: [{ count: 0 }] }, ...over });

let db;
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  db = [row(1, { question: { ...row(1).question, status: 'draft' }, solution_policy: 'locked' }), row(2), row(3)];
  api.fetchAssignment.mockResolvedValue({ data: draft, error: null });
  api.fetchAssignmentQuestions.mockImplementation(async () => ({ data: [...db].sort((a, b) => a.position - b.position), error: null }));
  api.fetchRecipients.mockResolvedValue({ data: [], error: null });
  api.fetchAssignmentClasses.mockResolvedValue({ data: [], error: null });
  api.removeAssignmentQuestion.mockImplementation(async (id) => { db = db.filter((x) => x.id !== id); return { error: null }; });
  let n = 0;
  api.restoreAssignmentQuestion.mockImplementation(async (_a, r) => {
    n += 1; const id = `new${n}`;
    db.push(row(Number(r.questionId.slice(1)), { id, position: r.position, hint_policy: r.hintPolicy, solution_policy: r.solutionPolicy }));
    return { data: { id }, error: null };
  });
  api.reorderAssignmentQuestions.mockImplementation(async (ids) => { ids.forEach((id, i) => { const x = db.find((r) => r.id === id); if (x) x.position = i + 1; }); return { error: null }; });
});
afterEach(() => vi.useRealTimers());

const renderPage = () => render(
  <MemoryRouter initialEntries={['/teacher/assignments/a1']}>
    <Routes><Route path="/teacher/assignments/:assignmentId" element={<AssignmentPage />} /></Routes>
  </MemoryRouter>);
const titles = () => [...document.querySelectorAll('ol li')].map((li) => li.querySelector('span[class*="qTitle"]')?.textContent).filter(Boolean);

describe('31.12 — removing a question from an assignment can be undone', () => {
  it('the remove action says what it does and stands apart from the "draft in the bank" label', async () => {
    renderPage();
    const btn = await screen.findByRole('button', { name: 'הסרה מהמטלה: שאלה 1' });
    expect(btn.closest('[class*="qActions"]')).not.toBeNull();
    expect(btn.closest('[class*="qActions"]').textContent).not.toMatch('טיוטה');
  });

  it('remove → bar with undo → the question comes back in the same place with the same settings', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'הסרה מהמטלה: שאלה 1' }));
    expect(await screen.findByRole('status')).toHaveTextContent('השאלה הוסרה מהמטלה');
    await waitFor(() => expect(titles()).toEqual(['שאלה 2', 'שאלה 3']));
    fireEvent.click(screen.getByRole('button', { name: /ביטול/ }));
    await waitFor(() => expect(titles()).toEqual(['שאלה 1', 'שאלה 2', 'שאלה 3']));
    expect(api.restoreAssignmentQuestion).toHaveBeenCalledWith('a1', expect.objectContaining({ questionId: 'q1', hintPolicy: 'on_request', solutionPolicy: 'locked' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('two removals in a row: one bar for both, undo brings both back in the original order', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'הסרה מהמטלה: שאלה 2' }));
    await waitFor(() => expect(titles()).toEqual(['שאלה 1', 'שאלה 3']));
    fireEvent.click(screen.getByRole('button', { name: 'הסרה מהמטלה: שאלה 1' }));
    await waitFor(() => expect(titles()).toEqual(['שאלה 3']));
    expect(screen.getByRole('status')).toHaveTextContent('2 שאלות הוסרו מהמטלה');
    fireEvent.click(screen.getByRole('button', { name: /ביטול/ }));
    await waitFor(() => expect(titles()).toEqual(['שאלה 1', 'שאלה 2', 'שאלה 3']));
  });

  it('after 20 seconds the bar leaves and the removal stays', async () => {
    renderPage();
    const btn = await screen.findByRole('button', { name: 'הסרה מהמטלה: שאלה 3' });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(btn);
    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy());
    for (let s = 0; s < 22; s += 1) await act(async () => { vi.advanceTimersByTime(1000); });
    expect(screen.queryByRole('status')).toBeNull();
    expect(api.restoreAssignmentQuestion).not.toHaveBeenCalled();
  });
});

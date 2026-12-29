import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const api = vi.hoisted(() => ({ next: null, calls: [] }));
vi.mock('../workspaceApi', () => ({
  recordAnswerActivity: vi.fn(async () => ({ data: null, error: null })),
  recordAnswerSnapshot: vi.fn(async () => ({ data: null, error: null })),
  fetchWorkspace: vi.fn(async () => api.next()),
  fetchHints: vi.fn(async () => ({ data: [], error: null })),
  fetchSolution: vi.fn(async () => ({ data: [], error: null })),
  fetchFinalAnswer: vi.fn(async () => ({ data: [], error: null })),
  revealHint: vi.fn(), revealSolution: vi.fn(), revealAnswer: vi.fn(), reportProgress: vi.fn(),
  saveAnswer: vi.fn(async () => ({ data: new Date().toISOString(), error: null })),
  submitAnswer: vi.fn(async (id) => { api.calls.push(`answer:${id}`); return { data: { ok: true, attempt: 1 }, error: null }; }),
  submitAssignmentRpc: vi.fn(async (id, partial) => { api.calls.push(`assignment:${id}:${!!partial}`); return { data: { ok: true, submitted_at: '2026-12-18T10:00:00Z' }, error: null }; }),
}));
import WorkspacePage from '../WorkspacePage';

if (typeof Range !== 'undefined') { Range.prototype.getClientRects ??= () => []; Range.prototype.getBoundingClientRect ??= () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }); }
window.scrollTo = () => {};
HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

const q = (i) => ({ id: `q${i}`, position: i, title: `שאלה ${i}`, body_md: `גוף ${i}`, question_type: 'text', programming_language: null, starter_code: null, hint_count: 0, has_solution: false, has_final_answer: false });
const ans = (i) => ({ id: `ans${i}`, assignment_question_id: `q${i}`, content: `תשובה ${i}`, status: 'draft', draft_saved_at: null, submitted_at: null });
const marks = (...ids) => ids.map((i) => ({ assignment_question_id: `q${i}`, state: 'solved' }));
const ws = (answers, progress = marks(1, 2)) => ({ data: { assignment: { id: 'a1', title: 'מטלה', instructions_md: '', status: 'published', due_at: null, course_id: 'c1', course: { title: 'מדעי המחשב', programming_language: 'java' },
  kind: 'submission', response_mode: 'full_solution', submission_required: true, hints_enabled: false, hints_staged: true,
  answer_visibility: 'after_submission', solution_visibility: 'after_submission', tracking_level: 'full', allow_late_submission: true },
  questions: [q(1), q(2)], answers, hints: [], solutions: [], finals: [], progress, mySubmittedAt: null, submissions: [] }, error: null });
const mount = () => render(<MemoryRouter initialEntries={['/student/assignments/a1']}><Routes><Route path="/student/assignments/:assignmentId" element={<WorkspacePage />} /></Routes></MemoryRouter>);
const dock = () => screen.getByRole('region', { name: 'ניווט בין השאלות והגשה' });

describe('submission assignment: "הגשת המטלה"', () => {
  beforeEach(() => { api.calls = []; });

  it('submits every answered question before the assignment, so the teacher sees them for review', async () => {
    api.next = async () => ws([ans(1), ans(2)]);
    mount();
    fireEvent.click(await waitFor(() => within(dock()).getByRole('button', { name: 'הגשת המטלה' })));
    await waitFor(() => expect(api.calls).toEqual(['answer:q1', 'answer:q2', 'assignment:a1:false']));
    // locked after submitting, but it says "submitted", not "closed"
    expect(await screen.findByText('המטלה הוגשה. אפשר לצפות בה, אבל לא לערוך.')).toBeTruthy();
    expect(screen.queryByText(/המטלה נסגרה/)).toBeNull();
  });

  it('a teacher-closed assignment still says "closed"', async () => {
    api.next = async () => { const r = ws([ans(1), ans(2)]); r.data.assignment.status = 'closed'; return r; };
    mount();
    expect(await screen.findByText('המטלה נסגרה. אפשר לצפות בה, אבל לא לערוך או להגיש.')).toBeTruthy();
  });

  it('partial work asks first and submits nothing until the student confirms', async () => {
    api.next = async () => ws([ans(1)]);
    mount();
    fireEvent.click(await waitFor(() => within(dock()).getByRole('button', { name: 'הגשת המטלה' })));
    const dialog = await screen.findByRole('dialog');
    expect(api.calls).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'הגשת המטלה' }));
    await waitFor(() => expect(api.calls).toEqual(['answer:q1', 'assignment:a1:true']));
  });

  it('stays closed until every question is marked, and the missing numbers jump to the question', async () => {
    api.next = async () => ws([ans(1), ans(2)], marks(1));
    mount();
    const btn = await waitFor(() => within(dock()).getByRole('button', { name: 'הגשת המטלה' }));
    expect(btn.disabled).toBe(true);
    const chip = within(dock()).getByRole('button', { name: 'שאלה 2: עוד לא סומן. מעבר לשאלה' });
    expect(within(dock()).queryByRole('button', { name: /שאלה 1: עוד לא סומן/ })).toBeNull();
    fireEvent.click(btn);
    expect(api.calls).toEqual([]);
    fireEvent.click(chip);
    expect(await screen.findByText('שאלה 2 מתוך 2', { selector: 'p' })).toBeTruthy();
  });

  it('the server refusal "unmarked" is explained, not a generic error', async () => {
    const { submitAssignmentRpc } = await import('../workspaceApi');
    submitAssignmentRpc.mockImplementationOnce(async () => ({ data: { ok: false, reason: 'unmarked', unmarked: 1 }, error: null }));
    api.next = async () => ws([ans(1), ans(2)]);
    mount();
    fireEvent.click(await waitFor(() => within(dock()).getByRole('button', { name: 'הגשת המטלה' })));
    expect(await screen.findByText(/כדי להגיש, צריך לסמן בכל שאלה/, { selector: 'p' })).toBeTruthy();
  });

  it('a code answer with a likely mistake gets a gentle check first, which never blocks', async () => {
    const codeQ = { ...q(2), question_type: 'code', programming_language: 'java', starter_code: 'class A\n{\n}' };
    const codeAns = { ...ans(2), content: 'class A\n{\n    void f()\n    {\n        int x = 5\n    }\n}' };
    api.next = async () => { const r = ws([ans(1), codeAns]); r.data.questions = [q(1), codeQ]; return r; };
    mount();
    fireEvent.click(await waitFor(() => within(dock()).getByRole('button', { name: 'הגשת המטלה' })));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('שאלה 2 · שורה 5')).toBeTruthy();
    expect(within(dialog).getByText('אולי חסר ; בסוף השורה')).toBeTruthy();
    expect(api.calls).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'להגיש בכל זאת' }));
    await waitFor(() => expect(api.calls).toEqual(['answer:q1', 'answer:q2', 'assignment:a1:false']));
  });

  it('a row of the check takes the student to that question', async () => {
    const codeQ = { ...q(2), question_type: 'code', programming_language: 'java', starter_code: '' };
    const codeAns = { ...ans(2), content: 'class A\n{\n    void f()\n    {\n' };
    api.next = async () => { const r = ws([ans(1), codeAns]); r.data.questions = [q(1), codeQ]; return r; };
    mount();
    fireEvent.click(await waitFor(() => within(dock()).getByRole('button', { name: 'הגשת המטלה' })));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button', { name: /שאלה 2 · שורה/ })[0]);
    expect(await screen.findByText('שאלה 2 מתוך 2', { selector: 'p' })).toBeTruthy();
    expect(api.calls).toEqual([]);
  });
});

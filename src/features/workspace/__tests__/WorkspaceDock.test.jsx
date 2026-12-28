import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const api = vi.hoisted(() => ({ next: null }));
vi.mock('../workspaceApi', () => ({
  recordAnswerActivity: vi.fn(async () => ({ data: null, error: null })),
  recordAnswerSnapshot: vi.fn(async () => ({ data: null, error: null })),
  fetchWorkspace: vi.fn(async () => api.next()),
  fetchHints: vi.fn(async () => ({ data: [], error: null })),
  fetchSolution: vi.fn(async () => ({ data: [], error: null })),
  fetchFinalAnswer: vi.fn(async () => ({ data: [], error: null })),
  revealHint: vi.fn(), revealSolution: vi.fn(), revealAnswer: vi.fn(), reportProgress: vi.fn(),
  saveAnswer: vi.fn(async () => ({ data: new Date().toISOString(), error: null })), submitAnswer: vi.fn(), submitAssignmentRpc: vi.fn(),
}));
import WorkspacePage from '../WorkspacePage';

if (typeof Range !== 'undefined') { Range.prototype.getClientRects ??= () => []; Range.prototype.getBoundingClientRect ??= () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }); }
window.scrollTo = () => {};

const q = (i) => ({ id: `q${i}`, position: i, title: `שאלה ${i}`, body_md: `גוף ${i}`, question_type: 'text', programming_language: null, starter_code: null, hint_count: 0, has_solution: false, has_final_answer: false });
const ws = (assignment) => ({ data: { assignment: { id: 'a1', title: 'מטלה', instructions_md: '', status: 'published', due_at: null, course_id: 'c1', course: { title: 'מתמטיקה', programming_language: null }, kind: null, ...assignment },
  questions: [q(1), q(2), q(3)], answers: [], hints: [], solutions: [], finals: [], progress: [], mySubmittedAt: null, submissions: [] }, error: null });
const mount = () => render(<MemoryRouter initialEntries={['/student/assignments/a1']}><Routes><Route path="/student/assignments/:assignmentId" element={<WorkspacePage />} /></Routes></MemoryRouter>);
const dock = () => screen.getByRole('region', { name: 'ניווט בין השאלות והגשה' });

describe('floating bottom bar (batch 18)', () => {
  it('holds question navigation and the one assignment-level submit action', async () => {
    api.next = async () => ws({});
    mount();
    await waitFor(() => expect(dock()).toBeTruthy());
    const bar = within(dock());
    expect(bar.getByText('שאלה 1 מתוך 3')).toBeTruthy();
    expect(bar.getByRole('button', { name: 'השאלה הקודמת' }).disabled).toBe(true);
    // the submit action lives in the bar, disabled with an explanation until every question is answered
    const submit = bar.getByRole('button', { name: 'שליחת המטלה לבדיקה' });
    expect(submit.disabled).toBe(true);
    expect(submit.getAttribute('aria-describedby')).toBe('submit-need-all');
    expect(document.getElementById('submit-need-all').textContent).toMatch('כדי לשלוח לבדיקה');
    // exactly one submit action on the page
    expect(screen.getAllByRole('button', { name: 'שליחת המטלה לבדיקה' })).toHaveLength(1);
  });

  it('next/prev move between questions and update the counter', async () => {
    api.next = async () => ws({});
    mount();
    await waitFor(() => expect(dock()).toBeTruthy());
    fireEvent.click(within(dock()).getByRole('button', { name: 'השאלה הבאה' }));
    await waitFor(() => expect(within(dock()).getByText('שאלה 2 מתוך 3')).toBeTruthy());
    expect(within(dock()).getByRole('button', { name: 'השאלה הקודמת' }).disabled).toBe(false);
  });

  it('new-model submission assignment: "הגשת המטלה" sits in the bar', async () => {
    api.next = async () => ws({ kind: 'submission', response_mode: 'full_solution', submission_required: true, hints_enabled: false, hints_staged: true,
      answer_visibility: 'after_submission', solution_visibility: 'after_submission', tracking_level: 'full', allow_late_submission: true });
    mount();
    await waitFor(() => expect(within(dock()).getByRole('button', { name: 'הגשת המטלה' })).toBeTruthy());
  });
});

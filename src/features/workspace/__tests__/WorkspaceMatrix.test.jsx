import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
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

// jsdom lacks layout APIs that CodeMirror calls
if (typeof Range !== 'undefined') { Range.prototype.getClientRects ??= () => []; Range.prototype.getBoundingClientRect ??= () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }); }

const COURSES = { math: { title: 'מתמטיקה 5 יח״ל', code: 'MATH5', programming_language: null }, cs: { title: 'מדעי המחשב', code: 'CS', programming_language: 'java' }, hist: { title: 'היסטוריה', code: 'HIST', programming_language: null } };
const KINDS = {
  legacy: { kind: null },
  submission: { kind: 'submission', response_mode: 'full_solution', submission_required: true, hints_enabled: true, hints_staged: true, answer_visibility: 'after_submission', solution_visibility: 'after_submission', tracking_level: 'full', allow_late_submission: true },
  guided: { kind: 'guided', response_mode: 'progress_only', submission_required: false, hints_enabled: true, hints_staged: true, answer_visibility: 'after_solved', solution_visibility: 'after_solved', tracking_level: 'progress', allow_late_submission: true },
  free: { kind: 'free', response_mode: 'progress_only', submission_required: false, hints_enabled: true, hints_staged: false, answer_visibility: 'open', solution_visibility: 'open', tracking_level: 'minimal', allow_late_submission: true },
};
const q = (i, o = {}) => ({ id: `q${i}`, position: i, title: `שאלה ${i}`, body_md: `גוף ${i} $x^2$`, question_type: 'text', programming_language: null, starter_code: null, hint_count: 2, has_solution: true, has_final_answer: true, hint_policy: 'on_request', solution_policy: 'after_submit', ...o });
function ws({ kind = 'legacy', course = 'math', questions = [q(1), q(2)], status = 'published', progress = [], mySubmittedAt = null, extra = {} } = {}) {
  return { data: { assignment: { id: 'a1', title: 'כותרת-בדיקה', instructions_md: 'הנחיות', status, due_at: null, course_id: 'c1', course: COURSES[course] ?? null, ...KINDS[kind], ...extra },
    questions, answers: [], hints: [], solutions: [], finals: [], progress, mySubmittedAt, submissions: [] }, error: null };
}
const mount = () => render(<MemoryRouter initialEntries={['/student/assignments/a1']}><Routes><Route path="/student/assignments/:assignmentId" element={<WorkspacePage />} /></Routes></MemoryRouter>);
const has = (t) => screen.queryAllByText(t, { exact: false }).length > 0;
const btn = (n) => screen.queryAllByRole('button', { name: new RegExp(n) })[0] ?? null;

let errSpy;
beforeEach(() => { errSpy = vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { const bad = errSpy.mock.calls.map((c) => String(c[0])).filter((m) => !/not wrapped in act|scrollTo|Not implemented/.test(m)); cleanup(); errSpy.mockRestore(); expect(bad).toEqual([]); });

describe('student workspace — render matrix (every screen state must render without errors)', () => {
  it('loading state', () => { api.next = () => new Promise(() => {}); mount(); expect(document.body.textContent.length).toBeGreaterThan(0); });
  it('error state', async () => { api.next = async () => ({ data: null, error: { message: 'x' } }); mount(); await waitFor(() => expect(screen.getByRole('alert').querySelector('button')).toBeTruthy()); });
  it('not found', async () => { api.next = async () => ({ data: null, error: null }); mount(); await waitFor(() => expect(screen.getByRole('link')).toBeTruthy()); });

  const types = { text: {}, code: { question_type: 'code', programming_language: 'java', starter_code: 'int f(){}' }, tracing: { question_type: 'tracing' } };
  for (const [kind] of Object.entries(KINDS)) for (const [ty, o] of Object.entries(types)) for (const course of ['math', 'cs', 'hist']) {
    it(`${kind} / ${ty} question / ${course} course renders`, async () => {
      api.next = async () => ws({ kind, course, questions: [q(1, o)] }); mount();
      await waitFor(() => expect(has('כותרת-בדיקה')).toBe(true));
      const progressOnly = KINDS[kind].response_mode === 'progress_only';
      expect(!!screen.queryByRole('radiogroup')).toBe(kind !== 'legacy');
      expect(has('התשובה שלך') || has('תשובה')).toBe(true);
      if (progressOnly) expect(has('אין צורך לכתוב תשובה')).toBe(true);
    });
  }

  it('legacy assignment: no new-model UI at all', async () => {
    api.next = async () => ws({ kind: 'legacy' }); mount(); await waitFor(() => expect(has('כותרת-בדיקה')).toBe(true));
    expect(!!screen.queryByRole('radiogroup')).toBe(false); expect(btn('הצגת התשובה הסופית')).toBeNull(); expect(btn('הגשת המטלה')).toBeNull();
  });
  for (const tl of ['full', 'progress', 'minimal']) it(`tracking ${tl}: student still reports progress`, async () => {
    api.next = async () => ws({ kind: 'guided', extra: { tracking_level: tl } }); mount(); await waitFor(() => expect(!!screen.queryByRole('radiogroup')).toBe(true));
  });
  it('submission: not submitted shows submit button; submitted shows banner and no button', async () => {
    api.next = async () => ws({ kind: 'submission' }); mount(); await waitFor(() => expect(btn('הגשת המטלה')).toBeTruthy());
    cleanup(); api.next = async () => ws({ kind: 'submission', mySubmittedAt: '2026-12-10T10:00:00Z' }); mount();
    await waitFor(() => expect(has('המטלה הוגשה')).toBe(true)); expect(btn('הגשת המטלה')).toBeNull();
  });
  it('submission on a closed assignment: submit disabled', async () => {
    api.next = async () => ws({ kind: 'submission', status: 'closed' }); mount(); await waitFor(() => expect(has('כותרת-בדיקה')).toBe(true));
    const b = btn('הגשת המטלה'); expect(!b || b.disabled).toBe(true);
  });
  it('hints disabled → no hints panel; staged=false → "show all hints"', async () => {
    api.next = async () => ws({ kind: 'guided', extra: { hints_enabled: false } }); mount(); await waitFor(() => expect(has('כותרת-בדיקה')).toBe(true));
    expect(btn('הצגת רמז')).toBeNull(); cleanup();
    api.next = async () => ws({ kind: 'free' }); mount(); await waitFor(() => expect(btn('הצגת כל הרמזים')).toBeTruthy());
  });
  it('question without optional data (no hints / solution / final answer / starter / body)', async () => {
    api.next = async () => ws({ kind: 'guided', questions: [q(1, { hint_count: 0, has_solution: false, has_final_answer: false, body_md: '', starter_code: null, title: '' })] });
    mount(); await waitFor(() => expect(!!screen.queryByRole('radiogroup')).toBe(true));
    expect(btn('הצגת התשובה הסופית')).toBeNull(); expect(btn('הצגת רמז')).toBeNull();
  });
  it('pre-migration shape (new columns absent entirely) renders as legacy', async () => {
    const r = ws({ kind: 'legacy', questions: [q(1)] }); for (const k of ['kind', 'response_mode', 'submission_required', 'hints_enabled', 'hints_staged', 'answer_visibility', 'solution_visibility', 'tracking_level', 'allow_late_submission']) delete r.data.assignment[k];
    for (const x of r.data.questions) delete x.has_final_answer; delete r.data.finals; delete r.data.progress; delete r.data.mySubmittedAt;
    api.next = async () => r; mount(); await waitFor(() => expect(has('כותרת-בדיקה')).toBe(true)); expect(!!screen.queryByRole('radiogroup')).toBe(false);
  });
  it('assignment without a loaded course', async () => { api.next = async () => ws({ kind: 'guided', course: 'none' }); mount(); await waitFor(() => expect(!!screen.queryByRole('radiogroup')).toBe(true)); });
  it('zero questions', async () => { api.next = async () => ws({ kind: 'guided', questions: [] }); mount(); await waitFor(() => expect(has('כותרת-בדיקה')).toBe(true)); });
  it('prior progress is shown as pressed', async () => {
    api.next = async () => ws({ kind: 'guided', progress: [{ assignment_question_id: 'q1', state: 'struggling' }] }); mount();
    await waitFor(() => expect(screen.getByRole('radiogroup', { name: 'איך הולך?' }).querySelector('[data-state="struggling"]').getAttribute('aria-checked')).toBe('true'));
  });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { flagged, panelMode, questionStats } from '../progressModel';

const st = vi.hoisted(() => ({ data: null, error: null }));
vi.mock('../assignmentsApi', () => ({ fetchProgress: vi.fn(async () => ({ data: st.data, error: st.error })) }));
import ProgressPanel from '../ProgressPanel';

const Q = [{ id: 'q1', title: 'א', hint_count: 2 }, { id: 'q2', title: 'ב', hint_count: 0 }, { id: 'q3', title: 'ג', hint_count: 2 }];
const S = [{ id: 's1', full_name: 'דנה' }, { id: 's2', full_name: 'רון' }, { id: 's3', full_name: 'נועה' }];
const R = (aq, s, state) => ({ assignment_question_id: aq, student_id: s, state });
const A = (o) => ({ id: 'a1', ...o });

describe('progress model', () => {
  const reports = [R('q1', 's1', 'solved'), R('q2', 's1', 'struggling'), R('q2', 's2', 'gave_up'), R('q2', 's3', 'solved'), R('q3', 's1', 'struggling'), R('qX', 's1', 'solved'), R('q1', 'ghost', 'solved')];
  it('tried and solved are separate; only listed students count', () => {
    const s = questionStats(Q, S, reports);
    expect(s[0]).toMatchObject({ tried: 1, solved: 1, ask: 0, gaveUp: 0, total: 3 });
    expect(s[1]).toMatchObject({ tried: 3, solved: 1, ask: 1, gaveUp: 1 });
  });
  it('"want to ask" and "gave up" are separate groups with the students\' names; most students first; empty ones omitted', () => {
    const f = flagged(Q, S, reports);
    expect(f.ask.map((x) => x.id)).toEqual(['q2', 'q3']); expect(f.ask[0].names).toEqual(['דנה']);
    expect(f.gaveUp.map((x) => x.id)).toEqual(['q2']); expect(f.gaveUp[0].names).toEqual(['רון']);
    expect(flagged([], [], [])).toEqual({ ask: [], gaveUp: [] });
  });
  it('panel mode per assignment', () => {
    expect(panelMode(null)).toBe('legacy'); expect(panelMode({ kind: null })).toBe('legacy');
    expect(panelMode({ kind: 'free', tracking_level: 'minimal', response_mode: 'progress_only' })).toBe('minimal');
    expect(panelMode({ kind: 'guided', tracking_level: 'progress', response_mode: 'progress_only' })).toBe('progress_only');
    expect(panelMode({ kind: 'submission', tracking_level: 'full', response_mode: 'full_solution' })).toBe('with_answers');
  });
});

const mount = (assignment, extra = {}, submittedAt = {}) => { st.data = { answers: [], reveals: [], reports: [], submittedAnswerIds: [], ...extra }; st.error = null;
  return render(<MemoryRouter><ProgressPanel questions={Q} students={S} assignmentId="a1" assignment={assignment} submittedAt={submittedAt} /></MemoryRouter>); };
afterEach(cleanup);

describe('ProgressPanel render matrix', () => {
  const g = A({ kind: 'guided', tracking_level: 'progress', response_mode: 'progress_only' });
  it('legacy: old table, no new-model sections', async () => {
    mount(A({ kind: null })); await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    expect(screen.queryByText('לתשומת לבך')).toBeNull();
  });
  it('legacy with assignment prop missing entirely', async () => { mount(undefined); await waitFor(() => expect(screen.getByRole('table')).toBeTruthy()); });
  it('minimal tracking: explanation, no per-student table', async () => {
    mount(A({ kind: 'free', tracking_level: 'minimal', response_mode: 'progress_only' }), { reports: [R('q1', 's1', 'solved')] });
    await waitFor(() => expect(screen.getByRole('note')).toBeTruthy()); expect(screen.queryByRole('table')).toBeNull(); expect(screen.queryByText('לתשומת לבך')).toBeNull();
  });
  it('progress_only: difficulties list + reported state per student', async () => {
    mount(g, { reports: [R('q2', 's1', 'struggling'), R('q2', 's2', 'gave_up'), R('q1', 's1', 'solved')] });
    await waitFor(() => expect(screen.getByText('לתשומת לבך')).toBeTruthy());
    expect(screen.getByText('שאלות שתלמידים רוצים לשאול אותי')).toBeTruthy(); expect(screen.getByText('שאלות שתלמידים ויתרו עליהן')).toBeTruthy();
    expect(screen.getByText(/תלמיד אחד: דנה/)).toBeTruthy(); expect(screen.getByText(/תלמיד אחד: רון/)).toBeTruthy();
    expect(screen.getAllByText('רוצה לשאול').length).toBeGreaterThan(0); expect(screen.getAllByText('ויתר').length).toBeGreaterThan(0);
  });
  it('progress_only with no reports yet', async () => { mount(g); await waitFor(() => expect(screen.getByText(/עדיין אין תלמידים שסימנו/)).toBeTruthy()); expect(screen.getByText('התלמידים עוד לא התחילו לעבוד.')).toBeTruthy(); });
  it('with_answers (submission): answer status plus reported state', async () => {
    mount(A({ kind: 'submission', tracking_level: 'full', response_mode: 'full_solution' }), { answers: [{ id: 'x', assignment_question_id: 'q1', student_id: 's1', status: 'draft' }], reports: [R('q1', 's1', 'struggling')] });
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy()); expect(screen.getAllByText('רוצה לשאול').length).toBeGreaterThan(0);
  });
  it('pre-migration response (no "reports" key) renders', async () => {
    st.data = { answers: [], reveals: [], submittedAnswerIds: [] }; st.error = null;
    render(<MemoryRouter><ProgressPanel questions={Q} students={S} assignmentId="a1" assignment={g} /></MemoryRouter>); await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
  });
  it('error state', async () => { st.data = null; st.error = { message: 'x' }; render(<MemoryRouter><ProgressPanel questions={Q} students={S} assignmentId="a1" assignment={g} /></MemoryRouter>); await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy()); });
  it('no students / no questions', async () => { st.data = { answers: [], reveals: [], reports: [], submittedAnswerIds: [] }; st.error = null;
    render(<MemoryRouter><ProgressPanel questions={[]} students={[]} assignmentId="a1" assignment={g} /></MemoryRouter>); await waitFor(() => expect(screen.getByRole('table')).toBeTruthy()); });
});

describe('long lists', () => {
  it('at most 5 questions per group, the rest summarised', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, title: `ש${i}`, hint_count: 0 }));
    st.data = { answers: [], reveals: [], submittedAnswerIds: [], reports: many.map((x) => R(x.id, 's1', 'struggling')) }; st.error = null;
    render(<MemoryRouter><ProgressPanel questions={many} students={S} assignmentId="a1" assignment={A({ kind: 'guided', tracking_level: 'progress', response_mode: 'progress_only' })} /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('שאלות שתלמידים רוצים לשאול אותי')).toBeTruthy());
    expect(screen.getByText(/ועוד 4 שאלות/)).toBeTruthy();
  });
});

describe('progress grid (29.12)', () => {
  const W = A({ kind: 'submission', tracking_level: 'full', response_mode: 'full_solution' });
  const rvl = (aq, s, kind) => ({ assignment_question_id: aq, student_id: s, kind });
  it('one row per student, name in its own row header, a chip per question with the details in its name', async () => {
    mount(W, {
      answers: [{ id: 'x1', assignment_question_id: 'q1', student_id: 's1', status: 'draft' }, { id: 'x2', assignment_question_id: 'q2', student_id: 's1', status: 'submitted' }],
      reveals: [rvl('q1', 's1', 'hint'), rvl('q1', 's1', 'hint'), rvl('q1', 's1', 'answer'), rvl('q1', 's1', 'solution')],
      submittedAnswerIds: ['x2'],
    });
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(1 + S.length);
    expect(screen.getByRole('rowheader', { name: /דנה/ })).toBeTruthy();
    const chip = screen.getByRole('img', { name: /דנה · שאלה 1: התחיל לכתוב · רמזים 2\/2 · ראה תשובה סופית · ראה פתרון/ });
    expect(chip.textContent).toContain('2'); // the hint count badge
    // a submitted answer opens the review screen
    // (no per-question "submitted": an answered question without a mark just says it was answered)
    expect(screen.getByRole('button', { name: /בדיקת ההגשה: דנה · שאלה 2: ענה/ })).toBeTruthy();
    expect(screen.queryByText(/הוגש\b/)).toBeNull();
    // untouched cells still say so in their name
    expect(screen.getByRole('img', { name: 'רון · שאלה 3: לא התחיל' })).toBeTruthy();
  });
  it('the chip shows the student\'s own mark; the summary counts "solved" marks and says once whether the assignment was submitted', async () => {
    mount(W, { answers: [{ id: 'x2', assignment_question_id: 'q2', student_id: 's1', status: 'submitted' }],
      reports: [R('q2', 's1', 'solved'), R('q1', 's1', 'struggling')] }, { s1: '2026-12-29T10:00:00Z' });
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    expect(screen.getByRole('img', { name: 'דנה · שאלה 2: פתר' }).getAttribute('data-state')).toBe('solved');
    expect(screen.getByRole('img', { name: 'דנה · שאלה 1: רוצה לשאול' }).getAttribute('data-state')).toBe('struggling');
    expect(screen.getAllByText('1/3')).toHaveLength(1);
    expect(screen.getAllByText('0/3')).toHaveLength(2);
    const sent = document.querySelectorAll('td [data-sent="yes"]');
    expect(sent).toHaveLength(1);
    expect(document.querySelectorAll('td [data-sent="no"]')).toHaveLength(2);
  });
  it('progress only: the chip shows the student\'s own report', async () => {
    mount(A({ kind: 'guided', tracking_level: 'progress', response_mode: 'progress_only' }), { reports: [R('q2', 's2', 'gave_up')] });
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    const chip = screen.getByRole('img', { name: 'רון · שאלה 2: ויתר' });
    expect(chip.getAttribute('data-state')).toBe('gave_up');
  });
});

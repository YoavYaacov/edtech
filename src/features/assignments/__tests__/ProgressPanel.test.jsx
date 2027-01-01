import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { flagged, panelMode, questionStats } from '../progressModel';

const st = vi.hoisted(() => ({ data: null, error: null }));
const rp = vi.hoisted(() => ({ result: { data: { ok: true }, error: null }, calls: [] }));
vi.mock('../assignmentsApi', () => ({ fetchProgress: vi.fn(async () => ({ data: st.data, error: st.error })),
  reopenSubmission: vi.fn(async (a, s) => { rp.calls.push([a, s]); return rp.result; }),
  teacherSubmitForStudent: vi.fn(async (a, s) => { rp.calls.push(['submit', a, s]); return rp.result; }) }));
import ProgressPanel, { assignmentTakesReopen } from '../ProgressPanel';
HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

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

describe('return for correction (M22) and the student name link', () => {
  const sub = A({ kind: 'submission', status: 'published', tracking_level: 'full', response_mode: 'full_solution', allow_late_submission: true });
  const sent = { s1: '2026-12-30T10:00:00Z', s2: '2026-12-30T11:00:00Z' };
  const answers = [{ id: 'x1', assignment_question_id: 'q1', student_id: 's1', status: 'submitted' }, { id: 'x2', assignment_question_id: 'q1', student_id: 's2', status: 'submitted' }];
  it('the rule mirrors the server: published submission, open, not past a no-late due date', () => {
    expect(assignmentTakesReopen(sub)).toBe(true);
    expect(assignmentTakesReopen({ ...sub, kind: 'guided' })).toBe(false);
    expect(assignmentTakesReopen({ ...sub, status: 'closed' })).toBe(false);
    expect(assignmentTakesReopen({ ...sub, closed_at: '2026-12-01' })).toBe(false);
    expect(assignmentTakesReopen({ ...sub, due_at: '2020-01-01', allow_late_submission: false })).toBe(false);
    expect(assignmentTakesReopen({ ...sub, due_at: '2020-01-01', allow_late_submission: true })).toBe(true);
  });
  it('button only for a submitted student whose checking has not started', async () => {
    mount(sub, { answers, submittedAnswerIds: ['x1', 'x2'], reviewStartedStudentIds: ['s2'] }, sent);
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'החזרה לתיקון: דנה' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'החזרה לתיקון: רון' })).toBeNull();   // checking started
    expect(screen.queryByRole('button', { name: 'החזרה לתיקון: נועה' })).toBeNull(); // not submitted
  });
  it('no button on a closed assignment', async () => {
    mount({ ...sub, status: 'closed' }, { answers, submittedAnswerIds: ['x1'] }, sent);
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /החזרה לתיקון/ })).toBeNull();
  });
  it('confirm calls the server once and reports success', async () => {
    rp.calls = []; rp.result = { data: { ok: true, answers_reopened: 1 }, error: null };
    const onReopened = vi.fn();
    st.data = { answers, reveals: [], reports: [], submittedAnswerIds: ['x1'] }; st.error = null;
    render(<MemoryRouter><ProgressPanel questions={Q} students={S} assignmentId="a1" assignment={sub} submittedAt={sent} onReopened={onReopened} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'החזרה לתיקון: דנה' }));
    expect(screen.getByText('להחזיר לתיקון את ההגשה של דנה?')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'החזרה לתיקון' }).at(-1));
    await waitFor(() => expect(screen.getByText('ההגשה של דנה חזרה לתיקון.')).toBeTruthy());
    expect(rp.calls).toEqual([['a1', 's1']]); expect(onReopened).toHaveBeenCalled();
  });
  it('a refusal shows its reason', async () => {
    rp.result = { data: { ok: false, reason: 'review_started' }, error: null };
    mount(sub, { answers, submittedAnswerIds: ['x1'] }, sent);
    fireEvent.click(await screen.findByRole('button', { name: 'החזרה לתיקון: דנה' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'החזרה לתיקון' }).at(-1));
    await waitFor(() => expect(screen.getByText(/כבר התחלת לבדוק/)).toBeTruthy());
  });
  it('the student name opens that student on the review screen', async () => {
    function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname + l.search}</p>; }
    st.data = { answers: [], reveals: [], reports: [], submittedAnswerIds: [] }; st.error = null;
    render(<MemoryRouter initialEntries={['/teacher/assignments/a1']}><Routes>
      <Route path="/teacher/assignments/a1" element={<ProgressPanel questions={Q} students={S} assignmentId="a1" assignment={sub} />} />
      <Route path="/teacher/assignments/a1/review" element={<Where />} />
    </Routes></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'פתיחת התשובות של רון' }));
    expect(screen.getByTestId('where').textContent).toBe('/teacher/assignments/a1/review?student=s2');
  });
});

describe('submit a reopened submission (M25)', () => {
  const sub = A({ kind: 'submission', status: 'published', tracking_level: 'full', response_mode: 'full_solution', allow_late_submission: true });
  const info = { s1: { reopenedAt: '2026-12-30T12:00:00Z', submittedBy: null }, s2: { reopenedAt: '2026-12-29T12:00:00Z', submittedBy: 'auto' } };
  const go = (assignment = sub, sent = { s2: '2026-12-30T13:00:00Z' }) => { st.data = { answers: [], reveals: [], reports: [], submittedAnswerIds: [] }; st.error = null;
    return render(<MemoryRouter><ProgressPanel questions={Q} students={S} assignmentId="a1" assignment={assignment} submittedAt={sent} recipientInfo={info} /></MemoryRouter>); };
  it('button only for a reopened student who has not sent again', async () => {
    go(); await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'החזרה להגשה: דנה' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'החזרה להגשה: רון' })).toBeNull();  // already sent (automatically)
    expect(screen.queryByRole('button', { name: 'החזרה להגשה: נועה' })).toBeNull(); // never reopened
  });
  it('also on a closed assignment', async () => {
    go({ ...sub, status: 'closed' }); expect(await screen.findByRole('button', { name: 'החזרה להגשה: דנה' })).toBeTruthy();
  });
  it('confirm submits once and reports', async () => {
    rp.calls = []; rp.result = { data: { ok: true, answers_submitted: 2 }, error: null };
    go(); fireEvent.click(await screen.findByRole('button', { name: 'החזרה להגשה: דנה' }));
    expect(screen.getByText('להגיש בשם דנה את התשובות הנוכחיות?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'הגשה' }));
    await waitFor(() => expect(screen.getByText('התשובות של דנה הוגשו.')).toBeTruthy());
    expect(rp.calls).toEqual([['submit', 'a1', 's1']]);
  });
});

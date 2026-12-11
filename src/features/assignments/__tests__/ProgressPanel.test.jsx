import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { hardest, panelMode, questionStats } from '../progressModel';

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
    expect(s[0]).toMatchObject({ tried: 1, solved: 1, stuck: 0, total: 3 });
    expect(s[1]).toMatchObject({ tried: 3, solved: 1, stuck: 2 });
  });
  it('hardest first, questions nobody is stuck on omitted', () => {
    expect(hardest(questionStats(Q, S, reports)).map((x) => x.id)).toEqual(['q2', 'q3']);
    expect(hardest([])).toEqual([]);
  });
  it('panel mode per assignment', () => {
    expect(panelMode(null)).toBe('legacy'); expect(panelMode({ kind: null })).toBe('legacy');
    expect(panelMode({ kind: 'free', tracking_level: 'minimal', response_mode: 'progress_only' })).toBe('minimal');
    expect(panelMode({ kind: 'guided', tracking_level: 'progress', response_mode: 'progress_only' })).toBe('progress_only');
    expect(panelMode({ kind: 'submission', tracking_level: 'full', response_mode: 'full_solution' })).toBe('with_answers');
  });
});

const mount = (assignment, extra = {}) => { st.data = { answers: [], reveals: [], reports: [], submittedAnswerIds: [], ...extra }; st.error = null;
  return render(<MemoryRouter><ProgressPanel questions={Q} students={S} assignmentId="a1" assignment={assignment} /></MemoryRouter>); };
afterEach(cleanup);

describe('ProgressPanel render matrix', () => {
  const g = A({ kind: 'guided', tracking_level: 'progress', response_mode: 'progress_only' });
  it('legacy: old table, no new-model sections', async () => {
    mount(A({ kind: null })); await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    expect(screen.queryByText('איפה מתקשים')).toBeNull();
  });
  it('legacy with assignment prop missing entirely', async () => { mount(undefined); await waitFor(() => expect(screen.getByRole('table')).toBeTruthy()); });
  it('minimal tracking: explanation, no per-student table', async () => {
    mount(A({ kind: 'free', tracking_level: 'minimal', response_mode: 'progress_only' }), { reports: [R('q1', 's1', 'solved')] });
    await waitFor(() => expect(screen.getByRole('note')).toBeTruthy()); expect(screen.queryByRole('table')).toBeNull(); expect(screen.queryByText('איפה מתקשים')).toBeNull();
  });
  it('progress_only: difficulties list + reported state per student', async () => {
    mount(g, { reports: [R('q2', 's1', 'struggling'), R('q2', 's2', 'gave_up'), R('q1', 's1', 'solved')] });
    await waitFor(() => expect(screen.getByText('איפה מתקשים')).toBeTruthy());
    expect(screen.getByText(/ניסו 2\/3/)).toBeTruthy(); expect(screen.getAllByText('מתקשה').length).toBeGreaterThan(0); expect(screen.getAllByText('ויתר').length).toBeGreaterThan(0);
  });
  it('progress_only with no reports yet', async () => { mount(g); await waitFor(() => expect(screen.getByText('עדיין אין דיווחי קושי.')).toBeTruthy()); expect(screen.getByText('התלמידים עוד לא התחילו לעבוד.')).toBeTruthy(); });
  it('with_answers (submission): answer status plus reported state', async () => {
    mount(A({ kind: 'submission', tracking_level: 'full', response_mode: 'full_solution' }), { answers: [{ id: 'x', assignment_question_id: 'q1', student_id: 's1', status: 'draft' }], reports: [R('q1', 's1', 'struggling')] });
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy()); expect(screen.getAllByText('מתקשה').length).toBeGreaterThan(0);
  });
  it('pre-migration response (no "reports" key) renders', async () => {
    st.data = { answers: [], reveals: [], submittedAnswerIds: [] }; st.error = null;
    render(<MemoryRouter><ProgressPanel questions={Q} students={S} assignmentId="a1" assignment={g} /></MemoryRouter>); await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
  });
  it('error state', async () => { st.data = null; st.error = { message: 'x' }; render(<MemoryRouter><ProgressPanel questions={Q} students={S} assignmentId="a1" assignment={g} /></MemoryRouter>); await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy()); });
  it('no students / no questions', async () => { st.data = { answers: [], reveals: [], reports: [], submittedAnswerIds: [] }; st.error = null;
    render(<MemoryRouter><ProgressPanel questions={[]} students={[]} assignmentId="a1" assignment={g} /></MemoryRouter>); await waitFor(() => expect(screen.getByRole('table')).toBeTruthy()); });
});

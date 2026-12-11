import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { hasAnswerBox, isNewModel, lockedNote, progressStats, reasonText, usesAssignmentSubmit } from '../aids';

const calls = [];
vi.mock('../workspaceApi', () => ({
  reportProgress: vi.fn(async (id, st) => { calls.push([id, st]); return globalThis.__progressResult ?? { data: { ok: true, state: st }, error: null }; }),
  revealAnswer: vi.fn(async () => globalThis.__revealResult ?? { data: { ok: true }, error: null }),
  fetchFinalAnswer: vi.fn(async () => globalThis.__finalRows ?? { data: [{ content_md: 'FINAL-42' }], error: null }),
}));
import { FinalAnswerPanel, ProgressReporter } from '../Aids';
import { useState } from 'react';

describe('aids helpers', () => {
  it('legacy assignment is not the new model and keeps the answer box', () => {
    expect(isNewModel({ kind: null })).toBe(false);
    expect(hasAnswerBox({ kind: null })).toBe(true);
    expect(usesAssignmentSubmit({ kind: null })).toBe(false);
  });
  it('progress_only hides the answer box; submission kind uses the assignment-level submit', () => {
    expect(hasAnswerBox({ kind: 'guided', response_mode: 'progress_only' })).toBe(false);
    expect(hasAnswerBox({ kind: 'submission', response_mode: 'full_solution' })).toBe(true);
    expect(usesAssignmentSubmit({ kind: 'submission', submission_required: true })).toBe(true);
    expect(usesAssignmentSubmit({ kind: 'guided' })).toBe(false);
  });
  it('tried and solved are separate numbers', () => {
    const qs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    expect(progressStats(qs, { a: 'solved', b: 'struggling', c: 'gave_up' })).toEqual({ total: 4, tried: 3, solved: 1 });
  });
  it('maps visibility and server reasons to text; open has no note', () => {
    expect(lockedNote('open')).toBeNull();
    expect(lockedNote('after_solved')).toContain('פתרתי');
    expect(reasonText('report_solved_first')).toContain('פתרתי');
    expect(reasonText('nope')).toBeNull();
  });
});

function Harness({ initial = null }) {
  const [st, setSt] = useState(initial);
  return <ProgressReporter aqId="q1" state={st} onChange={setSt} />;
}

describe('ProgressReporter', () => {
  beforeEach(() => { calls.length = 0; globalThis.__progressResult = undefined; });
  it('one click sets, clicking the active state clears (not_tried)', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /פתרתי/ }));
    await waitFor(() => expect(calls).toEqual([['q1', 'solved']]));
    expect(screen.getByRole('button', { name: /פתרתי/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /ביטול הסימון|פתרתי/ }));
    await waitFor(() => expect(calls[1]).toEqual(['q1', 'not_tried']));
  });
  it('switching solved → struggling sends the new state', async () => {
    render(<Harness initial="solved" />);
    fireEvent.click(screen.getByRole('button', { name: /מתקשה/ }));
    await waitFor(() => expect(calls).toEqual([['q1', 'struggling']]));
  });
  it('a failed save restores the previous state and tells the student', async () => {
    globalThis.__progressResult = { data: { ok: false, reason: 'closed_for_work' }, error: null };
    render(<Harness initial="solved" />);
    fireEvent.click(screen.getByRole('button', { name: /מתקשה/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByRole('button', { name: /פתרתי|ביטול/ }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('FinalAnswerPanel', () => {
  const asg = (v) => ({ kind: 'guided', answer_visibility: v });
  const base = { id: 'q1', has_final_answer: true };
  beforeEach(() => { globalThis.__revealResult = undefined; globalThis.__finalRows = undefined; });
  it('renders nothing when the question has no final answer', () => {
    const { container } = render(<FinalAnswerPanel aq={{ id: 'q1', has_final_answer: false }} assignment={asg('open')} content={null} onRevealed={() => {}} />);
    expect(container.textContent).toBe('');
  });
  it('shows a button plus when it opens; reveals and passes content up', async () => {
    const got = [];
    render(<FinalAnswerPanel aq={base} assignment={asg('after_solved')} content={null} onRevealed={(c) => got.push(c)} />);
    expect(screen.getByText(/ייפתח אחרי שתסמנו/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /הצגת התשובה הסופית/ }));
    await waitFor(() => expect(got).toEqual(['FINAL-42']));
  });
  it('server refusal is explained, nothing is shown', async () => {
    globalThis.__revealResult = { data: { ok: false, reason: 'report_solved_first' }, error: null };
    const got = [];
    render(<FinalAnswerPanel aq={base} assignment={asg('after_solved')} content={null} onRevealed={(c) => got.push(c)} />);
    fireEvent.click(screen.getByRole('button', { name: /הצגת התשובה הסופית/ }));
    await waitFor(() => expect(screen.getAllByText(/פתרתי/).length).toBeGreaterThan(1));
    expect(got).toEqual([]);
  });
  it('never → no button at all', () => {
    render(<FinalAnswerPanel aq={base} assignment={asg('never')} content={null} onRevealed={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

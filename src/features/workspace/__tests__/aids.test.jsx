import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { hasAnswerBox, isNewModel, lockedNote, progressStats, reasonText, usesAssignmentSubmit, visibilityMet } from '../aids';

const calls = [];
vi.mock('../workspaceApi', () => ({
  recordAnswerActivity: vi.fn(async () => ({ data: null, error: null })),
  recordAnswerSnapshot: vi.fn(async () => ({ data: null, error: null })),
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
  it('drops the "opens after…" note once its condition already happened', () => {
    expect(visibilityMet('after_submission', { assignmentSubmitted: true })).toBe(true);
    expect(visibilityMet('after_submission', { questionSubmitted: true })).toBe(false);
    expect(visibilityMet('after_question_done', { questionSubmitted: true })).toBe(true);
    expect(visibilityMet('after_part_done', { questionSubmitted: true })).toBe(true);
    expect(visibilityMet('after_solved', { solved: true })).toBe(true);
    expect(visibilityMet('never', { assignmentSubmitted: true, questionSubmitted: true, solved: true })).toBe(false);
    expect(lockedNote('after_submission', true)).toBeNull();
    expect(lockedNote('after_submission', false)).toContain('הגשת המטלה');
  });
});

function Harness({ initial = null, teacherName = null, disabled = false }) {
  const [st, setSt] = useState(initial);
  return <ProgressReporter aqId="q1" state={st} onChange={setSt} teacherName={teacherName} disabled={disabled} />;
}
const radio = (re) => screen.getByRole('radio', { name: re });

describe('ProgressReporter (sliding toggle)', () => {
  beforeEach(() => { calls.length = 0; globalThis.__progressResult = undefined; });
  it('all four states are visible at once; nothing selected → "not tried" is selected', () => {
    render(<Harness />);
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['טרם ניסיתי', 'פתרתי', 'לשאול את המורה', 'ויתרתי']);
    expect(radio(/טרם ניסיתי/).getAttribute('aria-checked')).toBe('true');
  });
  it('the teacher\'s first name is used, never hard-coded; unknown → "המורה"', () => {
    const { unmount } = render(<Harness teacherName="דנה" />);
    expect(radio(/לשאול את דנה/)).toBeTruthy(); unmount();
    render(<Harness />); expect(radio(/לשאול את המורה/)).toBeTruthy();
  });
  const STATES = [['not_tried', /טרם ניסיתי/], ['solved', /פתרתי/], ['struggling', /לשאול את/], ['gave_up', /ויתרתי/]];
  for (const [from] of STATES) for (const [to, re] of STATES) {
    if (from === to) continue;
    it(`${from} → ${to}: one tap, saved at once, no confirmation`, async () => {
      render(<Harness initial={from === 'not_tried' ? null : from} />);
      fireEvent.click(radio(re));
      await waitFor(() => expect(calls).toEqual([['q1', to]]));
      expect(radio(re).getAttribute('aria-checked')).toBe('true');
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  }
  it('tapping the selected state does nothing (no un-marking, no request)', async () => {
    render(<Harness initial="solved" />);
    fireEvent.click(radio(/פתרתי/));
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toEqual([]); expect(radio(/פתרתי/).getAttribute('aria-checked')).toBe('true');
  });
  it('a failed save restores the previous state and tells the student', async () => {
    globalThis.__progressResult = { data: { ok: false, reason: 'closed_for_work' }, error: null };
    render(<Harness initial="solved" />);
    fireEvent.click(radio(/לשאול את/));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(radio(/פתרתי/).getAttribute('aria-checked')).toBe('true');
  });
  it('rapid taps: the newest tap wins', async () => {
    render(<Harness />);
    fireEvent.click(radio(/פתרתי/)); fireEvent.click(radio(/ויתרתי/));
    await waitFor(() => expect(calls.length).toBe(2));
    expect(radio(/ויתרתי/).getAttribute('aria-checked')).toBe('true');
  });
  it('closed assignment: all cells disabled', () => {
    render(<Harness disabled />); screen.getAllByRole('radio').forEach((r) => expect(r.disabled).toBe(true));
  });
  it('arrow keys move the selection (RTL: left = next) and only the selected cell is in the tab order', async () => {
    render(<Harness initial="solved" />);
    expect(screen.getAllByRole('radio').filter((r) => r.tabIndex === 0).length).toBe(1);
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowLeft' });
    await waitFor(() => expect(calls).toEqual([['q1', 'struggling']]));
  });
  // drag: a 400px track, RTL (state 0 on the right). Each state is 100px wide.
  function dragAcross(fromX, toX) {
    const g = screen.getByRole('radiogroup');
    g.getBoundingClientRect = () => ({ left: 0, right: 400, width: 400, top: 0, bottom: 52, height: 52, x: 0, y: 0 });
    g.style.direction = 'rtl';
    fireEvent.pointerDown(g, { pointerId: 1, clientX: fromX, button: 0 });
    fireEvent.pointerMove(g, { pointerId: 1, clientX: (fromX + toX) / 2 });
    fireEvent.pointerMove(g, { pointerId: 1, clientX: toX });
    fireEvent.pointerUp(g, { pointerId: 1, clientX: toX });
    return g;
  }
  it('the thumb follows the selected state', () => {
    const { container } = render(<Harness initial="struggling" />);
    const thumb = container.querySelector('[class*="thumb"]');
    expect(thumb.getAttribute('data-at')).toBe('struggling');
    expect(thumb.style.getPropertyValue('--i')).toBe('2');
    expect(thumb.getAttribute('aria-hidden')).toBe('true');
  });
  it('dragging the thumb and releasing on a state saves that state once (RTL)', async () => {
    render(<Harness />);
    const g = dragAcross(380, 30);           // from "not tried" (right edge) to the leftmost state, "gave up"
    fireEvent.click(radio(/ויתרתי/));        // the click a browser fires after the drag is swallowed
    await waitFor(() => expect(calls).toEqual([['q1', 'gave_up']]));
    expect(radio(/ויתרתי/).getAttribute('aria-checked')).toBe('true');
    expect(g.hasAttribute('data-dragging')).toBe(false);
  });
  it('a tiny pointer movement is a tap, not a drag', async () => {
    render(<Harness />);
    dragAcross(250, 254);
    fireEvent.click(radio(/פתרתי/));
    await waitFor(() => expect(calls).toEqual([['q1', 'solved']]));
  });
  it('a cancelled drag changes nothing', async () => {
    render(<Harness initial="solved" />);
    const g = screen.getByRole('radiogroup');
    g.getBoundingClientRect = () => ({ left: 0, right: 400, width: 400, top: 0, bottom: 52, height: 52, x: 0, y: 0 });
    fireEvent.pointerDown(g, { pointerId: 1, clientX: 250, button: 0 });
    fireEvent.pointerMove(g, { pointerId: 1, clientX: 50 });
    fireEvent.pointerCancel(g, { pointerId: 1, clientX: 50 });
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toEqual([]); expect(radio(/פתרתי/).getAttribute('aria-checked')).toBe('true');
  });
  it('closed assignment: dragging does nothing', async () => {
    render(<Harness disabled />);
    dragAcross(380, 30);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toEqual([]);
  });
  it('meaning is not colour only: each state has its own text and icon', () => {
    const { container } = render(<Harness />);
    container.querySelectorAll('[role=radio]').forEach((b) => { expect(b.querySelector('svg')).toBeTruthy(); expect(b.textContent.trim().length).toBeGreaterThan(2); });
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

describe('FinalAnswerPanel after the condition is met', () => {
  it('keeps the reveal button but no longer says it opens after submission', () => {
    const a = { kind: 'submission', answer_visibility: 'after_submission' };
    const { rerender } = render(<FinalAnswerPanel aq={{ id: 'q9', has_final_answer: true }} assignment={a} content={null} onRevealed={() => {}} />);
    expect(screen.getByText('ייפתח אחרי הגשת המטלה.')).toBeTruthy();
    rerender(<FinalAnswerPanel aq={{ id: 'q9', has_final_answer: true }} assignment={a} content={null} met onRevealed={() => {}} />);
    expect(screen.queryByText('ייפתח אחרי הגשת המטלה.')).toBeNull();
    expect(screen.getByRole('button', { name: /הצגת התשובה הסופית/ })).toBeTruthy();
  });
});

describe('FinalAnswerPanel lock', () => {
  const a = { kind: 'submission', answer_visibility: 'after_submission' };
  it('while waiting: the button carries a lock, the note is not a visible line, only its description', () => {
    const { container, rerender } = render(<FinalAnswerPanel aq={{ id: 'q9', has_final_answer: true }} assignment={a} content={null} onRevealed={() => {}} />);
    const b = screen.getByRole('button', { name: /הצגת התשובה הסופית/ });
    expect(container.querySelector('p')).toBeNull();
    const desc = document.getElementById(b.getAttribute('aria-describedby'));
    expect(desc.textContent).toBe('ייפתח אחרי הגשת המטלה.');
    expect(desc.hidden).toBe(true);
    expect(b.querySelector('svg').getAttribute('class')).toMatch(/lock/);
    rerender(<FinalAnswerPanel aq={{ id: 'q9', has_final_answer: true }} assignment={a} content={null} met onRevealed={() => {}} />);
    const open = screen.getByRole('button', { name: /הצגת התשובה הסופית/ });
    expect(open.getAttribute('aria-describedby')).toBeNull();
    expect(open.querySelector('svg').getAttribute('class')).toMatch(/eye/);
  });
});

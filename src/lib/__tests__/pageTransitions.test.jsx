import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { Link, Route, Routes } from 'react-router-dom';
import AnimatedRouter from '../AnimatedRouter';
import { planTransition, registerAreas, runPageTransition, setSwipeOffset, takeFallbackPlan } from '../pageTransitions';

const loc = (pathname) => ({ pathname, search: '', hash: '' });
const teacher = [
  { to: '/teacher', end: true }, { to: '/teacher/students' }, { to: '/teacher/courses' }, { to: '/teacher/classes' },
  { to: '/teacher/lessons' }, { to: '/teacher/questions' }, { to: '/teacher/assignments' }, { to: '/teacher/review' },
];

beforeEach(() => { registerAreas(teacher); document.body.innerHTML = ''; });
afterEach(() => { delete document.startViewTransition; delete document.documentElement.dataset.vt; takeFallbackPlan(); });

describe('planTransition', () => {
  it('slides sideways between menu destinations, in menu order (RTL: a later item comes in from the left)', () => {
    expect(planTransition(loc('/teacher'), loc('/teacher/classes'), 'PUSH')).toEqual({ type: 'tab', dir: 'r' });
    expect(planTransition(loc('/teacher/review'), loc('/teacher/classes'), 'PUSH')).toEqual({ type: 'tab', dir: 'l' });
    expect(planTransition(loc('/teacher/assignments/a1'), loc('/teacher/classes'), 'PUSH')).toEqual({ type: 'tab', dir: 'l' });
    expect(planTransition(loc('/teacher/classes'), loc('/teacher'), 'POP')).toEqual({ type: 'tab', dir: 'l' });
  });

  it('pushes deeper and pops back inside an area', () => {
    expect(planTransition(loc('/teacher/assignments'), loc('/teacher/assignments/a1'), 'PUSH')).toEqual({ type: 'fwd' });
    expect(planTransition(loc('/teacher/assignments/a1'), loc('/teacher/assignments'), 'PUSH')).toEqual({ type: 'back' });
    expect(planTransition(loc('/teacher/assignments/a1/review'), loc('/teacher/assignments/a1'), 'POP')).toEqual({ type: 'back' });
    expect(planTransition(loc('/teacher'), loc('/teacher/assignments/a1'), 'PUSH')).toEqual({ type: 'fwd' });
  });

  it('does not animate redirects, same-screen changes, the chat or leaving the area', () => {
    expect(planTransition(loc('/teacher'), loc('/teacher/classes'), 'REPLACE')).toBeNull();
    expect(planTransition(loc('/teacher/classes'), { ...loc('/teacher/classes'), search: '?x=1' }, 'PUSH')).toBeNull();
    expect(planTransition(loc('/teacher/classes'), loc('/teacher/chat'), 'PUSH')).toBeNull();
    expect(planTransition(loc('/teacher/chat/c1'), loc('/teacher/classes'), 'POP')).toBeNull();
    expect(planTransition(loc('/teacher'), loc('/login'), 'PUSH')).toBeNull();
  });

  it('a card that is on screen grows into its own screen, and that screen shrinks back into it', () => {
    expect(planTransition(loc('/teacher/classes/k1'), loc('/teacher/classes/k1/links'), 'PUSH')).toEqual({ type: 'fwd' }); // no card
    document.body.innerHTML = '<section data-morph="links"></section>';
    expect(planTransition(loc('/teacher/classes/k1'), loc('/teacher/classes/k1/links'), 'PUSH')).toEqual({ type: 'morph-open', key: 'links' });
    expect(planTransition(loc('/teacher/classes/k1/links'), loc('/teacher/classes/k1'), 'POP')).toEqual({ type: 'morph-close', key: 'links' });
    // a screen that was not opened from its card goes back with the ordinary slide
    expect(planTransition(loc('/teacher/classes/k2/files'), loc('/teacher/classes/k2'), 'POP')).toEqual({ type: 'back' });
  });
});

function fakeViewTransitions() {
  let finish;
  const vt = { ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), finished: new Promise((r) => { finish = r; }) };
  const calls = [];
  document.startViewTransition = vi.fn((cb) => { calls.push(cb); return vt; });
  return { calls, finish: () => finish() };
}

describe('runPageTransition', () => {
  it('without View Transitions the screen changes at once and the entry animation gets the plan', () => {
    const update = vi.fn();
    runPageTransition({ type: 'tab', dir: 'r' }, update);
    expect(update).toHaveBeenCalledTimes(1);
    expect(takeFallbackPlan()).toEqual({ type: 'tab', dir: 'r', dx: 0 });
  });

  it('marks the transition kind, continues a finger swipe from where it was, and cleans up after', async () => {
    const vt = fakeViewTransitions();
    const reset = vi.fn(); setSwipeOffset(-120, reset);
    const update = vi.fn();
    runPageTransition({ type: 'tab', dir: 'l' }, update);
    const root = document.documentElement;
    expect(root.dataset.vt).toBe('tab-l');
    expect(root.style.getPropertyValue('--vt-dx')).toBe('-120px');
    expect(update).not.toHaveBeenCalled();
    await vt.calls[0]();
    expect(reset).toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
    vt.finish(); await new Promise((r) => setTimeout(r, 0));
    expect(root.dataset.vt).toBeUndefined();
    expect(root.style.getPropertyValue('--vt-dx')).toBe('');
  });

  it('names the card before and the whole screen after, for the grow animation (and the reverse on the way back)', async () => {
    document.body.innerHTML = '<main data-scroll-root=""><section data-morph="board"></section></main>';
    const card = document.querySelector('[data-morph]'); const root = document.documentElement;
    let vt = fakeViewTransitions();
    runPageTransition({ type: 'morph-open', key: 'board' }, () => {});
    expect(card.style.viewTransitionName).toBe('vt-morph');
    await vt.calls[0]();
    expect(card.style.viewTransitionName).toBe('');
    expect(root.style.viewTransitionName).toBe('vt-morph');
    vt.finish(); await new Promise((r) => setTimeout(r, 0));
    expect(root.style.viewTransitionName).toBe('');
    vt = fakeViewTransitions();
    runPageTransition({ type: 'morph-close', key: 'board' }, () => {});
    expect(root.style.viewTransitionName).toBe('vt-morph');
    await vt.calls[0]();
    expect(root.style.viewTransitionName).toBe('');
    expect(card.style.viewTransitionName).toBe('vt-morph');
    vt.finish(); await new Promise((r) => setTimeout(r, 0));
    expect(card.style.viewTransitionName).toBe('');
  });

  it('waits a moment for a screen that is still loading, never long', async () => {
    document.body.innerHTML = '<main data-scroll-root=""><div data-loading=""></div></main>';
    const vt = fakeViewTransitions();
    runPageTransition({ type: 'fwd' }, () => {});
    const t0 = Date.now(); await vt.calls[0]();
    expect(Date.now() - t0).toBeGreaterThanOrEqual(140);
    expect(Date.now() - t0).toBeLessThan(400);
    vt.finish();
  });

  it('the screen still changes if the browser refuses the transition', () => {
    document.startViewTransition = () => { throw new Error('nope'); };
    const update = vi.fn();
    runPageTransition({ type: 'fwd' }, update);
    expect(update).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });
});

describe('AnimatedRouter', () => {
  it('renders the new screen inside the transition when the move is animated', async () => {
    window.history.replaceState(null, '', '/teacher/assignments');
    const vt = fakeViewTransitions();
    render(<AnimatedRouter><Routes>
      <Route path="/teacher/assignments" element={<Link to="/teacher/assignments/a1">פתח</Link>} />
      <Route path="/teacher/assignments/a1" element={<p>מטלה</p>} />
    </Routes></AnimatedRouter>);
    await act(async () => { screen.getByText('פתח').click(); });
    await waitFor(() => expect(document.startViewTransition).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('מטלה')).toBeNull(); // still the old screen until the snapshot is taken
    await act(async () => { await vt.calls[0](); });
    expect(screen.getByText('מטלה')).toBeTruthy();
  });

  it('a move without animation renders as usual', async () => {
    window.history.replaceState(null, '', '/teacher/assignments');
    fakeViewTransitions();
    render(<AnimatedRouter><Routes>
      <Route path="/teacher/assignments" element={<Link to="/login">יציאה</Link>} />
      <Route path="/login" element={<p>כניסה</p>} />
    </Routes></AnimatedRouter>);
    await act(async () => { screen.getByText('יציאה').click(); });
    expect(await screen.findByText('כניסה')).toBeTruthy();
    expect(document.startViewTransition).not.toHaveBeenCalled();
  });
});

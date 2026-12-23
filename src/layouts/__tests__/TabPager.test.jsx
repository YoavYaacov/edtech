import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { ClipboardList, GraduationCap, Home } from 'lucide-react';
import { settleMs, swipeCommits } from '../useTabPager';

vi.mock('../../features/auth/AuthProvider', () => ({ useAuth: () => ({ profile: { role: 'teacher', full_name: 'דנה' }, signOut: vi.fn() }) }));
vi.mock('../../features/notifications/useNotificationCenter', () => ({ useNotificationCenter: () => ({ items: [], loading: false, error: null, reload: vi.fn(), markRead: vi.fn() }) }));
vi.mock('../../features/notifications/NotificationBell', () => ({ default: () => null }));
vi.mock('../../features/chat/useChatUnread', () => ({ useChatUnread: () => 0 }));

import AppShell from '../AppShell';

const items = [
  { to: '/teacher', label: 'בית', icon: Home, end: true },
  { to: '/teacher/classes', label: 'כיתות', icon: GraduationCap },
  { to: '/teacher/assignments', label: 'מטלות', icon: ClipboardList },
];
function Where() { const { pathname } = useLocation(); return <p data-testid="where">{pathname}<input aria-label="שדה" /></p>; }

let phone = true;
beforeEach(() => {
  phone = true;
  window.matchMedia = (q) => ({ matches: q.includes('max-width') ? phone : false, media: q, addEventListener() {}, removeEventListener() {} });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 400 });
});
afterEach(() => { delete window.matchMedia; });

function setup(start = '/teacher') {
  const r = render(<MemoryRouter initialEntries={[start]}><Routes>
    <Route path="/teacher" element={<AppShell items={items} />}><Route path="*" element={<Where />} /><Route index element={<Where />} /></Route>
  </Routes></MemoryRouter>);
  return r.container.querySelector('main');
}

// a touch drag from (x0, y) by dx, dy in `steps` moves over `ms`
function drag(el, { x0 = 200, y = 300, dx, dy = 0, steps = 6, ms = 300, target = el }) {
  let t = 1000;
  const ev = (type, x, yy) => {
    const touches = type === 'touchend' ? [] : [{ clientX: x, clientY: yy, identifier: 1, target }];
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { touches, changedTouches: [{ clientX: x, clientY: yy }] });
    Object.defineProperty(e, 'timeStamp', { value: t });
    target.dispatchEvent(e);
    return e;
  };
  act(() => { ev('touchstart', x0, y); });
  let last;
  for (let i = 1; i <= steps; i += 1) { t += ms / steps; act(() => { last = ev('touchmove', x0 + (dx * i) / steps, y + (dy * i) / steps); }); }
  act(() => { ev('touchend', x0 + dx, y + dy); });
  return last;
}

describe('finger swipe between bottom-bar destinations', () => {
  it('a long drag to the right opens the next destination (RTL), to the left the previous one', () => {
    const main = setup('/teacher/classes');
    drag(main, { dx: 180 });
    expect(screen.getByTestId('where').textContent).toBe('/teacher/assignments');
    drag(main, { dx: -180 });
    expect(screen.getByTestId('where').textContent).toBe('/teacher/classes');
  });

  it('a quick flick is enough; a short slow drag springs back', () => {
    const main = setup('/teacher');
    drag(main, { dx: 60, ms: 60 });
    expect(screen.getByTestId('where').textContent).toBe('/teacher/classes');
    drag(main, { dx: 50, ms: 600 });
    expect(screen.getByTestId('where').textContent).toBe('/teacher/classes');
  });

  it('a vertical scroll stays a scroll', () => {
    const main = setup('/teacher');
    const e = drag(main, { dx: 40, dy: 200 });
    expect(e.defaultPrevented).toBe(false);
    expect(screen.getByTestId('where').textContent).toBe('/teacher');
  });

  it('nothing past the last destination, and not from a field', () => {
    const main = setup('/teacher/assignments');
    drag(main, { dx: 200 });
    expect(screen.getByTestId('where').textContent).toBe('/teacher/assignments');
    drag(main, { dx: -200, target: screen.getByLabelText('שדה') });
    expect(screen.getByTestId('where').textContent).toBe('/teacher/assignments');
  });

  it('not on an inner screen of an area', () => {
    const main = setup('/teacher/classes/k1');
    drag(main, { dx: 200 });
    expect(screen.getByTestId('where').textContent).toBe('/teacher/classes/k1');
  });

  it('not on a computer', () => {
    phone = false;
    const main = setup('/teacher');
    drag(main, { dx: 200 });
    expect(screen.getByTestId('where').textContent).toBe('/teacher');
  });

  it('the rest of the move goes at the speed of the hand', () => {
    expect(settleMs(300, 0)).toBe(380); // let go without moving: a calm finish
    expect(settleMs(300, 1)).toBe(300); // 1 px/ms: 300px take 300ms
    expect(settleMs(300, 3)).toBe(120); // a fast flick: as fast as allowed
  });

  it('a tap on a bottom-bar item opens it (with its slide on a phone)', () => {
    setup('/teacher');
    fireEvent.click(screen.getAllByRole('link', { name: 'מטלות' }).find((a) => a.closest('[data-tabbar]')));
    expect(screen.getByTestId('where').textContent).toBe('/teacher/assignments');
  });

  it('keeps the destinations\' real screens ready, and a swipe slides the real one in', async () => {
    const withPages = [
      { ...items[0], page: () => <p>מסך הבית</p> },
      { ...items[1], page: () => <p>מסך הכיתות</p> },
      { ...items[2], page: () => <p>מסך המטלות</p> },
    ];
    const r = render(<MemoryRouter initialEntries={['/teacher/classes']}><Routes>
      <Route path="/teacher" element={<AppShell items={withPages} />}><Route path="*" element={<Where />} /><Route index element={<Where />} /></Route>
    </Routes></MemoryRouter>);
    const main = r.container.querySelector('main');
    // both neighbours, with their own words, hidden from screen readers and inert
    await waitFor(() => expect(r.container.querySelector('[data-pane="/teacher/assignments"]')).toBeTruthy(), { timeout: 3000 });
    const next = r.container.querySelector('[data-pane="/teacher/assignments"]');
    expect(next.textContent).toContain('מסך המטלות');
    expect(next.getAttribute('aria-hidden')).toBe('true');
    expect(r.container.querySelector('[data-pane="/teacher"]').textContent).toContain('מסך הבית');
    drag(main, { dx: 180 });
    expect(screen.getByTestId('where').textContent).toBe('/teacher/assignments');
    // the slid-in screen covers its page until that page is ready, then goes back behind the edge (kept alive)
    const pane = () => r.container.querySelector('[data-pane="/teacher/assignments"]');
    await waitFor(() => expect(pane().style.transform).toBe('translate3d(100vw, 0, 0)'), { timeout: 3000 });
    // every bottom-bar destination is kept ready, also the one on screen
    expect(r.container.querySelector('[data-pane="/teacher/classes"]')).toBeTruthy();
  });

  it('a prepared screen that redirects never moves the user, and a destination opens on its own main screen', async () => {
    function Map() { const { courseId } = useParams(); return <p>מפה {courseId}</p>; }
    const withPages = [
      { ...items[0], page: () => <p>מסך הבית</p> },
      { ...items[1], page: Map, home: '/teacher/classes/c1', params: { courseId: 'c1' } },
      { ...items[2], page: () => <Navigate to="/teacher/classes" replace /> }, // redirects when it opens
    ];
    const r = render(<MemoryRouter initialEntries={['/teacher']}><Routes>
      <Route path="/teacher" element={<AppShell items={withPages} />}><Route path="*" element={<Where />} /><Route index element={<Where />} /></Route>
    </Routes></MemoryRouter>);
    await waitFor(() => expect(r.container.querySelector('[data-pane="/teacher/assignments"]')).toBeTruthy(), { timeout: 3000 });
    await new Promise((res) => { setTimeout(res, 50); });
    expect(screen.getByTestId('where').textContent).toBe('/teacher'); // the redirecting screen did not take the user away
    expect(r.container.querySelector('[data-pane="/teacher/classes"]').textContent).toContain('מפה c1');
    const main = r.container.querySelector('main');
    drag(main, { dx: 180 });
    expect(screen.getByTestId('where').textContent).toBe('/teacher/classes/c1'); // straight to the screen it opens on
    drag(main, { dx: -180 }); // and the swipe works from there too
    expect(screen.getByTestId('where').textContent).toBe('/teacher');
  });

  it('commit rule', () => {
    expect(swipeCommits(150, 0.1, 400)).toBe(true);
    expect(swipeCommits(60, 0.1, 400)).toBe(false);
    expect(swipeCommits(60, 0.8, 400)).toBe(true);
    expect(swipeCommits(60, -0.8, 400)).toBe(false); // a flick back the other way
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { Home } from 'lucide-react';

vi.mock('../../features/auth/AuthProvider', () => ({ useAuth: () => ({ profile: { role: 'teacher', full_name: 'דנה' }, signOut: vi.fn() }) }));
vi.mock('../../features/notifications/useNotificationCenter', () => ({ useNotificationCenter: () => ({ items: [], loading: false, error: null, reload: vi.fn(), markRead: vi.fn() }) }));
vi.mock('../../features/notifications/NotificationBell', () => ({ default: () => null }));
vi.mock('../../features/chat/useChatUnread', () => ({ useChatUnread: () => 0 }));

import AppShell from '../AppShell';

let go;
function Nav() { go = useNavigate(); return null; }

function setup(start) {
  const animate = vi.fn(() => ({ cancel() {} }));
  Element.prototype.animate = animate;
  render(<MemoryRouter initialEntries={[start]}><Routes>
    <Route path="/teacher" element={<AppShell items={[{ to: '/teacher', label: 'לוח בקרה', icon: Home, end: true }]} />}>
      <Route path="*" element={<Nav />} />
    </Route></Routes></MemoryRouter>);
  return animate;
}

afterEach(() => { delete Element.prototype.animate; });

// On a phone the chat is a fixed full-screen layer inside the content; a transform on the content would make it jump.
describe('AppShell screen entry', () => {
  it('animates an ordinary screen change', () => {
    const animate = setup('/teacher/classes');
    act(() => go('/teacher/assignments'));
    expect(animate).toHaveBeenCalledTimes(1);
  });

  it('does not animate the content into, within or out of the chat', () => {
    const animate = setup('/teacher/classes');
    act(() => go('/teacher/chat'));
    act(() => go('/teacher/chat/ch-k1'));
    act(() => go('/teacher/chat'));
    act(() => go('/teacher/classes'));
    expect(animate).not.toHaveBeenCalled();
  });
});

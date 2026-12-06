import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Home } from 'lucide-react';

vi.mock('../../features/auth/AuthProvider', () => ({ useAuth: () => ({ profile: { role: 'teacher', full_name: 'דנה' }, signOut: vi.fn() }) }));
vi.mock('../../features/notifications/useNotificationCenter', () => ({ useNotificationCenter: () => ({ items: [], loading: false, error: null, reload: vi.fn(), markRead: vi.fn() }) }));
vi.mock('../../features/notifications/NotificationBell', () => ({ default: () => null }));

import AppShell from '../AppShell';

describe('AppShell', () => {
  it('the logo links to home from anywhere (sidebar and mobile top bar)', () => {
    render(<MemoryRouter initialEntries={['/teacher/classes/k1']}><Routes>
      <Route path="/teacher" element={<AppShell items={[{ to: '/teacher', label: 'לוח בקרה', icon: Home, end: true }]} />}>
        <Route path="classes/k1" element={<div />} />
      </Route></Routes></MemoryRouter>);
    const links = screen.getAllByRole('link', { name: 'לוח בקרה' }).filter((a) => a.querySelector('img'));
    expect(links).toHaveLength(2);
    links.forEach((a) => expect(a.getAttribute('href')).toBe('/teacher'));
  });
});

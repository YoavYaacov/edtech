import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  fetchTeacherClasses: vi.fn(), taGroups: vi.fn(), taLinkGroup: vi.fn(), taPending: vi.fn(), identityBackupStatus: vi.fn(),
}));
vi.mock('../classesApi', () => api);
vi.mock('../../content/contentApi', () => ({ fetchCourses: () => Promise.resolve({ data: [{ id: 'c1', title: 'מתמטיקה', is_archived: false }], error: null }) }));
import TeacherClassesPage from '../TeacherClassesPage';

const klass = { id: 'k1', title: 'כיתה א', course_id: 'c1', course: { title: 'מתמטיקה' }, members: [{ student_id: 's1' }, { student_id: 's2' }] };
const render_ = () => render(<MemoryRouter><TeacherClassesPage /></MemoryRouter>);

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.fetchTeacherClasses.mockResolvedValue({ data: [klass], error: null });
  api.taGroups.mockResolvedValue({ data: { ok: false, reason: 'not_available' }, error: null });
  api.taPending.mockResolvedValue({ data: { ok: false }, error: null });
  api.identityBackupStatus.mockResolvedValue({ data: { ok: false }, error: null });
});

describe('TeacherClassesPage', () => {
  it('active classes: one click into the class, no explanations or banners', async () => {
    render_();
    expect(await screen.findByText(/מתמטיקה · 2 תלמידים/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /כיתה א/ }).getAttribute('href')).toBe('/teacher/classes/k1');
    expect(screen.queryByText('כיתות שטרם נפתחו בהבנתי')).toBeNull();     // nothing waiting → the area is not shown
    expect(screen.queryByTestId('ta-banner')).toBeNull();
  });
  it('empty state points to the courses', async () => {
    api.fetchTeacherClasses.mockResolvedValue({ data: [], error: null });
    render_();
    expect(await screen.findByText('אין עדיין כיתות.')).toBeTruthy();
  });
  it('TeacherApp classes not opened yet are listed, and opening one uses the existing link call', async () => {
    api.taGroups.mockResolvedValue({ data: { ok: true, groups: [{ id: 'g1', name: 'י׳ 3', students: 24, class_id: null }, { id: 'g2', name: 'מחוברת', students: 5, class_id: 'k1' }] }, error: null });
    api.taLinkGroup.mockResolvedValue({ data: { ok: true, class_id: 'k9' }, error: null });
    render_();
    expect(await screen.findByText('כיתות שטרם נפתחו בהבנתי')).toBeTruthy();
    expect(screen.getByText('י׳ 3')).toBeTruthy();
    expect(screen.queryByText('מחוברת')).toBeNull();                        // already open: not offered again
    fireEvent.click(screen.getByRole('button', { name: 'פתיחה בהבנתי' }));
    await waitFor(() => expect(api.taLinkGroup).toHaveBeenCalledWith('c1', 'g1', null));
    await waitFor(() => expect(api.fetchTeacherClasses).toHaveBeenCalledTimes(2)); // list refreshed
  });
  it('a failed opening is shown on that row, not hidden', async () => {
    api.taGroups.mockResolvedValue({ data: { ok: true, groups: [{ id: 'g1', name: 'י׳ 3', students: 24, class_id: null }] }, error: null });
    api.taLinkGroup.mockResolvedValue({ data: null, error: { message: 'x' } });
    render_();
    fireEvent.click(await screen.findByRole('button', { name: 'פתיחה בהבנתי' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
  it('a real fault looking up the TeacherApp classes is shown with retry', async () => {
    api.taGroups.mockResolvedValue({ data: null, error: { message: 'net' } });
    render_();
    expect(await screen.findByText('לא הצלחנו לבדוק כיתות זמינות.')).toBeTruthy();
  });
  it('changes waiting for approval appear on the class they concern', async () => {
    api.taPending.mockResolvedValue({ data: { ok: true, classes: [{ class_id: 'k1', title: 'כיתה א', pending: 3, course_id: 'c1' }], unlinked_groups: 0 }, error: null });
    render_();
    expect(await screen.findByText(/3 שינויים ממתינים/)).toBeTruthy();
  });
});

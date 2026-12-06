import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const ok = (data) => Promise.resolve({ data, error: null });
const cls = vi.hoisted(() => ({ fetchClassInfo: vi.fn(), fetchLinkables: vi.fn(), taGroups: vi.fn(), taPreview: vi.fn(), taLinkGroup: vi.fn(), taApply: vi.fn(), taUnlink: vi.fn(),
  fetchActiveJoinLink: vi.fn(), listJoinRequests: vi.fn(), listPosts: vi.fn() }));
const content = vi.hoisted(() => ({ fetchClasses: vi.fn(), fetchEnrollments: vi.fn(), fetchTopics: vi.fn(), fetchTopicStatuses: vi.fn(), setClassMember: vi.fn(), setTopicStatus: vi.fn(), deleteClass: vi.fn() }));
vi.mock('../classesApi', () => ({ ...cls, joinUrl: (t) => t }));
vi.mock('../../content/contentApi', () => content);
vi.mock('../ClassBoard', () => ({ default: () => <div>BOARD</div> }));
HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

import TeacherClassBoardPage from '../TeacherClassBoardPage';

const students = [{ student: { id: 's1', full_name: 'נועה' } }, { student: { id: 's2', full_name: 'אורי' } }, { student: { id: 's3', full_name: 'גלי' } }];
beforeEach(() => {
  [...Object.values(cls), ...Object.values(content)].forEach((f) => f.mockReset());
  cls.fetchClassInfo.mockReturnValue(ok({ id: 'k1', title: 'יא׳ 1', course_id: 'c1', course: { title: 'מתמטיקה' } }));
  cls.fetchLinkables.mockReturnValue(ok(null));
  cls.taGroups.mockReturnValue(ok({ ok: false, reason: 'not_available' }));
  cls.fetchActiveJoinLink.mockReturnValue(ok(null));
  cls.listJoinRequests.mockReturnValue(ok([]));
  content.fetchClasses.mockReturnValue(ok([{ id: 'k1', members: [{ student_id: 's1' }, { student_id: 's2' }] }]));
  content.fetchEnrollments.mockReturnValue(ok(students));
  content.fetchTopics.mockReturnValue(ok([{ id: 't1', parent_id: null, title: 'אלגברה' }, { id: 't2', parent_id: 't1', title: 'משוואות' }]));
  content.fetchTopicStatuses.mockReturnValue(ok([{ class_id: 'k1', topic_id: 't2', status: 'learning' }]));
  content.setClassMember.mockReturnValue(ok(null));
  content.setTopicStatus.mockReturnValue(ok(null));
  content.deleteClass.mockReturnValue(ok(null));
});
const renderPage = (url = '/teacher/classes/k1') => render(
  <MemoryRouter initialEntries={[url]}><Routes>
    <Route path="/teacher/classes/:classId" element={<TeacherClassBoardPage />} />
    <Route path="/teacher/classes" element={<div>LIST</div>} />
  </Routes></MemoryRouter>);

describe('Class environment', () => {
  it('shows the class, a way back to the list, the students, and icon actions with accessible names', async () => {
    renderPage();
    expect(await screen.findByText('נועה')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'יא׳ 1' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'כיתות' }).getAttribute('href')).toBe('/teacher/classes');
    ['הוספת תלמיד לכיתה', 'קישור הצטרפות ורשימה', 'פעולות נוספות'].forEach((n) => expect(screen.getByRole('button', { name: n })).toBeTruthy());
    expect(screen.queryByText('גלי')).toBeNull(); // not a member
  });
  it('removes a student and adds one through the picker', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'הסרת נועה מהכיתה' }));
    await waitFor(() => expect(content.setClassMember).toHaveBeenCalledWith('k1', 's1', false));
    fireEvent.click(screen.getByRole('button', { name: 'הוספת תלמיד לכיתה' }));
    fireEvent.change(await screen.findByLabelText('בחירת תלמיד'), { target: { value: 's3' } });
    fireEvent.click(screen.getByRole('button', { name: 'הוספה' }));
    await waitFor(() => expect(content.setClassMember).toHaveBeenCalledWith('k1', 's3', true));
  });
  it('switches to the board and to topics, where the study status of a topic can be changed', async () => {
    renderPage();
    await screen.findByText('נועה');
    fireEvent.click(screen.getByRole('radio', { name: 'לוח' }));
    expect(screen.getByText('BOARD')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'נושאים' }));
    const sel = await screen.findByLabelText('סטטוס לימוד: משוואות');
    expect(sel.value).toBe('learning');
    fireEvent.change(sel, { target: { value: 'learned' } });
    await waitFor(() => expect(content.setTopicStatus).toHaveBeenCalledWith('k1', 't2', 'learned'));
  });
  it('join link opens as a panel; deleting a class needs confirmation and returns to the list', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'קישור הצטרפות ורשימה' }));
    expect(await screen.findByText(/אין קישור פעיל/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'פעולות נוספות' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'מחיקת כיתה' }));
    expect(content.deleteClass).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'מחיקת הכיתה' }));
    await waitFor(() => expect(content.deleteClass).toHaveBeenCalledWith('k1'));
    expect(await screen.findByText('LIST')).toBeTruthy();
  });
  it('TeacherApp actions appear only for the TeacherApp owner, inside the class', async () => {
    renderPage();
    await screen.findByText('נועה');
    fireEvent.click(screen.getByRole('button', { name: 'פעולות נוספות' }));
    expect(screen.queryByRole('menuitem', { name: /TeacherApp/ })).toBeNull();
  });
  it('a linked class offers the sync panel, opened directly from a pending-changes link', async () => {
    cls.taGroups.mockReturnValue(ok({ ok: true, groups: [{ id: 'g1', name: 'קבוצה י', students: 3, class_id: 'k1' }] }));
    cls.taPreview.mockReturnValue(ok({ ok: true, group: 'י', items: [], linked: 3, without_id: 0 }));
    renderPage('/teacher/classes/k1?panel=sync');
    expect(await screen.findByText('הכיתה מעודכנת.')).toBeTruthy();
  });
});

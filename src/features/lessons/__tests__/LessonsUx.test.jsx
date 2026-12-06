import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const ok = (data) => Promise.resolve({ data, error: null });
const api = vi.hoisted(() => ({ fetchLessons: vi.fn(), fetchUploadContext: vi.fn(), importVersion: vi.fn(), fetchLesson: vi.fn(), fetchBundle: vi.fn(), fetchClassesOf: vi.fn(),
  publishVersion: vi.fn(), restoreVersion: vi.fn(), unpublishLesson: vi.fn(), archiveLesson: vi.fn(), setLessonTopics: vi.fn(), setEarlyAccess: vi.fn() }));
vi.mock('../lessonsApi', () => api);
vi.mock('../../content/contentApi', () => ({ fetchTopics: () => Promise.resolve({ data: [], error: null }) }));
vi.mock('../LessonFrame', () => ({ default: ({ html }) => <div data-testid="frame">{html}</div> }));
vi.mock('../../questions/TopicPicker', () => ({ default: () => <div>PICKER</div> }));
HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

import LessonsPage from '../LessonsPage';
import LessonDetailPage from '../LessonDetailPage';

const L = (id, title, o = {}) => ({ id, title, course_id: 'c1', course: { title: 'מתמטיקה' }, topics: [{ topic_id: 't' }], versions: [{ version_no: 1 }], is_archived: false, published_version_id: null, ...o });
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.fetchUploadContext.mockReturnValue(ok([]));
  api.fetchLessons.mockReturnValue(ok([L('a', 'פונקציות', { published_version_id: 'v1' }), L('b', 'סדרות'), L('c', 'ישן', { is_archived: true })]));
});

describe('Lessons list', () => {
  it('shows active lessons only by default, with a view icon per row; upload is behind an icon', async () => {
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    expect(await screen.findByText('פונקציות')).toBeTruthy();
    expect(screen.queryByText('ישן')).toBeNull();
    expect(screen.getByRole('link', { name: 'צפייה בשיעורון: פונקציות' }).getAttribute('href')).toBe('/teacher/lessons/a?view=1');
    expect(screen.getByRole('button', { name: 'העלאת שיעורונים' })).toBeTruthy();
    expect(document.querySelector('[hidden] input[type=file]')).toBeTruthy(); // mounted (queue survives) but hidden
  });
  it('search and status filter narrow the list and live in the URL', async () => {
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    await screen.findByText('פונקציות');
    fireEvent.change(screen.getByLabelText('חיפוש שיעורון'), { target: { value: 'סד' } });
    expect(screen.queryByText('פונקציות')).toBeNull();
    expect(screen.getByText('סדרות')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('חיפוש שיעורון'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('סינון לפי סטטוס'), { target: { value: 'archived' } });
    expect(screen.getByText('ישן')).toBeTruthy();
    expect(screen.queryByText('סדרות')).toBeNull();
    fireEvent.change(screen.getByLabelText('סינון לפי סטטוס'), { target: { value: 'draft' } });
    expect(screen.getByText('סדרות')).toBeTruthy();
    expect(screen.queryByText('פונקציות')).toBeNull();
  });
});

const detail = (extra = {}) => ({ lesson: { id: 'a', title: 'פונקציות', course_id: 'c1', course: { title: 'מתמטיקה' }, topics: [{ topic_id: 't' }], is_archived: false, published_version_id: 'v2', ...extra },
  versions: [{ id: 'v2', version_no: 2, created_at: '2026-12-01', size_bytes: 2048 }, { id: 'v1', version_no: 1, created_at: '2026-11-01', size_bytes: 1024 }], early: [] });
const renderDetail = (url = '/teacher/lessons/a') => render(
  <MemoryRouter initialEntries={[url]}><Routes>
    <Route path="/teacher/lessons/:lessonId" element={<LessonDetailPage />} />
    <Route path="/teacher/lessons" element={<div>LIST</div>} />
  </Routes></MemoryRouter>);

describe('Lesson page', () => {
  beforeEach(() => {
    api.fetchLesson.mockReturnValue(ok(detail()));
    api.fetchClassesOf.mockReturnValue(ok([{ id: 'k1', title: 'יא׳ 1' }]));
    api.fetchBundle.mockReturnValue(ok('<p>HTML</p>'));
    api.publishVersion.mockReturnValue(ok({ ok: true }));
    api.restoreVersion.mockReturnValue(ok({ ok: true }));
  });
  it('versions by default with icon view links; publish is the visible action; restore asks first', async () => {
    renderDetail();
    expect(await screen.findByText('גרסה 2')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'צפייה בגרסה 1' }).getAttribute('href')).toBe('/teacher/lessons/a?view=1&v=v1');
    fireEvent.click(screen.getByRole('button', { name: 'פרסום' }));
    await waitFor(() => expect(api.publishVersion).toHaveBeenCalledWith('v1'));
    // v1 is older than the latest and not live → restore is in its row menu, behind a confirmation
    const menus = screen.getAllByRole('button', { name: 'פעולות נוספות' });
    fireEvent.click(menus[menus.length - 1]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'שחזור וגרסה חדשה' }));
    expect(api.restoreVersion).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'שחזור' }));
    await waitFor(() => expect(api.restoreVersion).toHaveBeenCalledWith('v1'));
  });
  it('the other areas are one tab away; the viewer gives the lesson the screen', async () => {
    renderDetail();
    await screen.findByText('גרסה 2');
    fireEvent.click(screen.getByRole('radio', { name: 'זמינות' }));
    expect(screen.getByLabelText('יא׳ 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'נושאים' }));
    expect(screen.getByText('PICKER')).toBeTruthy();
  });
  it('view mode loads the live version in a frame and offers a way back', async () => {
    renderDetail('/teacher/lessons/a?view=1');
    expect((await screen.findByTestId('frame')).textContent).toBe('<p>HTML</p>');
    expect(api.fetchBundle).toHaveBeenCalledWith('v2');
    expect(screen.getByRole('link', { name: 'חזרה לשיעורון' })).toBeTruthy();
  });
});

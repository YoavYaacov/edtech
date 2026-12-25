import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const ok = (data) => Promise.resolve({ data, error: null });
const api = vi.hoisted(() => ({ fetchLessons: vi.fn(), fetchUploadContext: vi.fn(), importVersion: vi.fn(), fetchLesson: vi.fn(), fetchBundle: vi.fn(), fetchClassesOf: vi.fn(),
  publishVersion: vi.fn(), restoreVersion: vi.fn(), unpublishLesson: vi.fn(), archiveLesson: vi.fn(), setLessonTopics: vi.fn(), setEarlyAccess: vi.fn(), fetchAvailabilityContext: vi.fn() }));
vi.mock('../lessonsApi', () => api);
vi.mock('../../content/contentApi', () => ({ fetchTopics: () => Promise.resolve({ data: [], error: null }) }));
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'teacher' } }) }));
vi.mock('../LessonFrame', () => ({ default: ({ html }) => <div data-testid="frame">{html}</div> }));
vi.mock('../../questions/TopicPicker', () => ({ default: () => <div>PICKER</div> }));
HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

import LessonsPage from '../LessonsPage';
import LessonDetailPage from '../LessonDetailPage';

const L = (id, title, o = {}) => ({ id, title, course_id: 'c1', course: { title: 'מתמטיקה' }, topics: [{ topic_id: 't' }], versions: [{ id: `v-${id}1`, version_no: 1 }, { id: `v-${id}2`, version_no: 2 }], is_archived: false, published_version_id: null, ...o });
// course c1: topic t (main topic, level 2); class k1 has it open, k2 does not (a student is in both k1 and k2)
const AV = {
  classes: [{ id: 'k1', title: 'יא׳ 1', course_id: 'c1', members: [{ student_id: 's1' }, { student_id: 's2' }] }, { id: 'k2', title: 'יא׳ 2', course_id: 'c1', members: [{ student_id: 's2' }, { student_id: 's3' }] }],
  topics: [{ id: 'u', course_id: 'c1', parent_id: null, is_archived: false }, { id: 't', course_id: 'c1', parent_id: 'u', is_archived: false }],
  statuses: [{ class_id: 'k1', topic_id: 't', status: 'learning' }], early: [],
};
const OPEN_KEY = 'teacher-lessons:c1:_loose'; // these lessons have no known topic, so they sit in the "בלי נושא" group
beforeEach(() => {
  window.sessionStorage.clear();
  window.sessionStorage.setItem(OPEN_KEY, '1'); // the tree starts folded; most tests look inside the open group
  Object.values(api).forEach((f) => f.mockReset());
  api.fetchUploadContext.mockReturnValue(ok([]));
  api.fetchAvailabilityContext.mockReturnValue(ok(AV));
  api.fetchLessons.mockReturnValue(ok([L('a', 'פונקציות', { published_version_id: 'v1' }), L('b', 'סדרות'), L('c', 'ישן', { is_archived: true })]));
});

describe('Lessons list', () => {
  it('the tree starts fully folded, and a search opens it so the matches show', async () => {
    window.sessionStorage.clear();
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    const group = await screen.findByRole('button', { name: /בלי נושא/ });
    expect(group.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('פונקציות')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'פונק' } });
    expect(await screen.findByText('פונקציות')).toBeTruthy();
    expect(screen.queryByText('סדרות')).toBeNull();
  });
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

describe('Lessons list: independent actions per lesson', () => {
  it('each lesson has its own view and settings icons; only drafts get a quick-publish icon', async () => {
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    await screen.findByText('פונקציות');
    expect(screen.getByRole('link', { name: 'עריכה והגדרות: פונקציות' }).getAttribute('href')).toBe('/teacher/lessons/a');
    expect(screen.getByRole('link', { name: 'צפייה בשיעורון: סדרות' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'פרסום: פונקציות' })).toBeNull(); // already published
    expect(screen.getByRole('button', { name: 'פרסום: סדרות' })).toBeTruthy();
  });
  it('quick publish opens the "to whom" dialog; nothing is published until it is confirmed; a double click publishes once', async () => {
    let release; api.publishVersion.mockReturnValue(new Promise((r) => { release = r; }));
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'פרסום: סדרות' }));
    const dlg = await screen.findByRole('dialog', { hidden: true });
    expect(within(dlg).getByText('פרסום שיעורון')).toBeTruthy();
    expect(api.publishVersion).not.toHaveBeenCalled();
    expect(await within(dlg).findByText('זמינה אוטומטית')).toBeTruthy(); // k1: topic open
    expect(within(dlg).getByLabelText('מתן גישה מוקדמת: יא׳ 2')).toBeTruthy(); // k2: can be given early access
    const go = within(dlg).getByRole('button', { name: 'פרסום' });
    fireEvent.click(go); fireEvent.click(go);
    expect(api.publishVersion).toHaveBeenCalledTimes(1);
    expect(api.publishVersion).toHaveBeenCalledWith('v-b2');
    expect(api.setEarlyAccess).not.toHaveBeenCalled(); // publishing without picking classes adds no access
    release({ data: { ok: true }, error: null });
    await waitFor(() => expect(api.fetchLessons.mock.calls.length).toBeGreaterThan(1));
  });
  it('summary counts distinct students (a student in two classes counts once) and updates with the picked classes', async () => {
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'פרסום: סדרות' }));
    const dlg = await screen.findByRole('dialog', { hidden: true });
    expect(await within(dlg).findByText(/זמין ל־2 תלמידים בכיתה אחת/)).toBeTruthy();
    fireEvent.click(within(dlg).getByLabelText('מתן גישה מוקדמת: יא׳ 2'));
    expect(within(dlg).getByText(/זמין ל־3 תלמידים ב־2 כיתות/)).toBeTruthy(); // s2 is in both classes
  });
  it('picked classes get early access after the version is published', async () => {
    api.publishVersion.mockResolvedValue({ data: { ok: true }, error: null });
    api.setEarlyAccess.mockResolvedValue({ data: { ok: true }, error: null });
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'פרסום: סדרות' }));
    const dlg = await screen.findByRole('dialog', { hidden: true });
    fireEvent.click(await within(dlg).findByLabelText('מתן גישה מוקדמת: יא׳ 2'));
    fireEvent.click(within(dlg).getByRole('button', { name: 'פרסום' }));
    await waitFor(() => expect(api.setEarlyAccess).toHaveBeenCalledWith('b', 'k2', true));
    expect(api.setEarlyAccess).toHaveBeenCalledTimes(1);
  });
  it('partial failure is not shown as success, and the retry only repeats the failed access (no second publish)', async () => {
    api.publishVersion.mockResolvedValue({ data: { ok: true }, error: null });
    api.setEarlyAccess.mockResolvedValueOnce({ data: null, error: { message: 'x' } }).mockResolvedValue({ data: { ok: true }, error: null });
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'פרסום: סדרות' }));
    const dlg = await screen.findByRole('dialog', { hidden: true });
    fireEvent.click(await within(dlg).findByLabelText('מתן גישה מוקדמת: יא׳ 2'));
    fireEvent.click(within(dlg).getByRole('button', { name: 'פרסום' }));
    expect(await within(dlg).findByText(/הגרסה פורסמה, אך לא ניתנה גישה מוקדמת ל: יא׳ 2/)).toBeTruthy();
    expect(screen.queryByText('פורסם')).toBeNull(); // no full-success toast
    fireEvent.click(within(dlg).getByRole('button', { name: 'ניסיון חוזר' }));
    await waitFor(() => expect(api.setEarlyAccess).toHaveBeenCalledTimes(2));
    expect(api.publishVersion).toHaveBeenCalledTimes(1);
  });
  it('a lesson without topics is explained inside the dialog with a link to fix it, and cannot be confirmed', async () => {
    api.fetchLessons.mockReturnValue(ok([L('n', 'בלי נושא', { topics: [] })]));
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'פרסום: בלי נושא' }));
    const dlg = await screen.findByRole('dialog', { hidden: true });
    expect(within(dlg).getByText(/צריך לשייך לפחות נושא/)).toBeTruthy();
    expect(within(dlg).getByRole('link', { name: 'לשיוך נושאים' }).getAttribute('href')).toBe('/teacher/lessons/n?tab=topics');
    expect(within(dlg).queryByRole('button', { name: 'פרסום' })).toBeNull();
  });
  it('the list says what is actually available: draft / available to N classes / waiting for a topic to open', async () => {
    api.fetchLessons.mockReturnValue(ok([L('a', 'פתוח', { published_version_id: 'v1' }), L('w', 'ממתין', { published_version_id: 'v1', topics: [{ topic_id: 'zz' }] }), L('b', 'חדש')]));
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    expect(await screen.findByText('פורסם · זמין לכיתה אחת')).toBeTruthy();
    expect(screen.getByText('פורסם · ממתין לפתיחת נושא')).toBeTruthy();
    expect(screen.getByText('טיוטה', { selector: 'span' })).toBeTruthy();
  });
});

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
    expect(screen.queryByRole('button', { name: 'פרסום גרסה 2' })).toBeNull(); // the live version has no publish icon
    fireEvent.click(screen.getByRole('button', { name: 'פרסום גרסה 1' }));
    const dlg = (await screen.findByText('פרסום שיעורון')).closest('dialog');
    fireEvent.click(await within(dlg).findByRole('button', { name: 'פרסום' }));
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
    // the back arrow leads to the list; a separate settings icon leads to the lesson settings
    expect(screen.getByRole('link', { name: 'כל השיעורונים' }).getAttribute('href')).toBe('/teacher/lessons');
    expect(screen.getByRole('link', { name: 'עריכה והגדרות' }).getAttribute('href')).toBe('/teacher/lessons/a');
  });
});

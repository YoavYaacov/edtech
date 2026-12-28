import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const ok = (data) => Promise.resolve({ data, error: null });
const cls = vi.hoisted(() => ({ fetchClassInfo: vi.fn(), fetchLinkables: vi.fn(), taGroups: vi.fn(), taPreview: vi.fn(), taLinkGroup: vi.fn(), taApply: vi.fn(), taUnlink: vi.fn(),
  fetchActiveJoinLink: vi.fn(), listJoinRequests: vi.fn(), listPosts: vi.fn(), fetchClassAssignments: vi.fn(), fetchPersonalAssignments: vi.fn(), listClassLinks: vi.fn(), setClassLayout: vi.fn() }));
const studentsApi = vi.hoisted(() => ({ fetchStudentCourses: vi.fn() }));
vi.mock('../../students/studentsApi', () => studentsApi);
const content = vi.hoisted(() => ({ fetchClasses: vi.fn(), fetchEnrollments: vi.fn(), fetchTopics: vi.fn(), fetchTopicStatuses: vi.fn(), setClassMember: vi.fn(), setTopicStatus: vi.fn(), deleteClass: vi.fn() }));
vi.mock('../classesApi', () => ({ ...cls, joinUrl: (t) => t }));
vi.mock('../classFilesApi', async (orig) => ({ ...(await orig()), listClassFiles: () => Promise.resolve({ data: [], error: null }), uploadClassFile: (...a) => upload(...a) }));
const upload = vi.fn(() => Promise.resolve({ data: { ok: true }, error: null }));
vi.mock('../../content/contentApi', () => content);
vi.mock('../ClassBoard', () => ({ default: ({ startCreating }) => <div>{startCreating ? 'BOARD NEW' : 'BOARD'}</div> }));
HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

import TeacherClassBoardPage from '../TeacherClassBoardPage';

const students = [{ student: { id: 's1', full_name: 'נועה' } }, { student: { id: 's2', full_name: 'אורי' } }, { student: { id: 's3', full_name: 'גלי' } }];
beforeEach(() => {
  [...Object.values(cls), ...Object.values(content)].forEach((f) => f.mockReset());
  cls.fetchClassInfo.mockReturnValue(ok({ id: 'k1', title: 'יא׳ 1', course_id: 'c1', course: { title: 'מתמטיקה' } }));
  cls.fetchLinkables.mockReturnValue(ok(null));
  cls.listClassLinks.mockReturnValue(ok([{ id: 'l1', title: 'אתר הספר', url: 'https://example.com/book' }]));
  cls.taGroups.mockReturnValue(ok({ ok: false, reason: 'not_available' }));
  cls.fetchActiveJoinLink.mockReturnValue(ok(null));
  cls.listJoinRequests.mockReturnValue(ok([]));
  cls.listPosts.mockReturnValue(ok([{ id: 'p1', body: '**מבחן** ביום ראשון', pinned: true, created_at: '2026-12-10T08:00:00Z' }]));
  const past = new Date(Date.now() - 2 * 864e5).toISOString(); const later = new Date(Date.now() + 5 * 864e5).toISOString();
  cls.fetchClassAssignments.mockReturnValue(ok({
    assignments: [{ id: 'a1', title: 'סדרות', status: 'published', due_at: later }, { id: 'a2', title: 'פיתגורס', status: 'published', due_at: past },
      { id: 'a3', title: 'ישנה', status: 'closed', due_at: past }, { id: 'a4', title: 'תרגול', status: 'published', due_at: null, submission_required: false }],
    recipients: [{ assignment_id: 'a1', student_id: 's1', submitted_at: past }, { assignment_id: 'a1', student_id: 's2', submitted_at: null },
      { assignment_id: 'a1', student_id: 's3', submitted_at: past }, // s3 is not in this class: not counted
      { assignment_id: 'a2', student_id: 's1', submitted_at: null }, { assignment_id: 'a4', student_id: 's1', submitted_at: null }],
  }));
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
    <Route path="/teacher/classes/:classId/:part" element={<TeacherClassBoardPage />} />
    <Route path="/teacher/classes" element={<div>LIST</div>} />
    <Route path="/teacher" element={<div>HOME</div>} />
  </Routes></MemoryRouter>);

describe('Class environment (cards)', () => {
  it('one page with the cards in a fixed order, a way back, and icon actions with accessible names', async () => {
    renderPage();
    expect(await screen.findByText('נועה')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'יא׳ 1', level: 1 })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'כיתות' }).getAttribute('href')).toBe('/teacher/classes');
    const cards = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(cards).toEqual(['מטלות', 'לוח', 'התקדמות בחומר', 'קישורים', 'קבצים', 'תלמידים']);
    ['סידור הכרטיסים', 'פעולות נוספות'].forEach((n) => expect(screen.getByRole('button', { name: n })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'קישור הצטרפות ורשימה' })).toBeNull(); // lives with the students now
    ['פתיחת מטלות', 'פתיחת לוח', 'פתיחת התקדמות בחומר', 'פתיחת תלמידים', 'הודעה חדשה', 'הוספת תלמידים']
      .forEach((n) => expect(screen.getByRole('link', { name: n })).toBeTruthy());
    expect(screen.getByRole('link', { name: 'פתיחת לוח' }).getAttribute('href')).toBe('/teacher/classes/k1/board');
    expect(screen.queryByText('גלי')).toBeNull(); // not a member
  });
  it('files card: the upload icon opens the file picker and the picked files upload on the files screen', async () => {
    renderPage();
    await screen.findByText('נועה');
    const button = screen.getByRole('button', { name: 'העלאת קובץ' });
    const input = screen.getByTestId('card-file-input');
    const click = vi.spyOn(input, 'click');
    fireEvent.click(button);
    expect(click).toHaveBeenCalled();
    const f = new File(['x'], 'דף.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [f] } });
    expect(await screen.findByRole('heading', { level: 1, name: 'קבצים' })).toBeTruthy();
    await waitFor(() => expect(upload).toHaveBeenCalledWith('k1', f));
  });
  it('cards follow the order saved for the class; keys it leaves out follow in the default order', async () => {
    cls.fetchClassInfo.mockReturnValue(ok({ id: 'k1', title: 'יא׳ 1', course_id: 'c1', layout: ['students', 'board'], course: { title: 'מתמטיקה' } }));
    renderPage();
    await screen.findByText('נועה');
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent))
      .toEqual(['תלמידים', 'לוח', 'מטלות', 'התקדמות בחומר', 'קישורים', 'קבצים']);
  });
  const handleOf = (name) => screen.getByRole('button', { name: `גרירה לשינוי הסדר: ${name}` });
  it('arranging: no arrows; moving a card re-orders the page at once and the order is saved for the class', async () => {
    cls.setClassLayout.mockReturnValue(ok({ ok: true }));
    renderPage();
    await screen.findByText('נועה');
    fireEvent.click(screen.getByRole('button', { name: 'סידור הכרטיסים' }));
    expect(screen.queryByRole('button', { name: /למעלה|למטה/ })).toBeNull();
    fireEvent.keyDown(handleOf('לוח'), { key: 'ArrowUp' });
    await waitFor(() => expect(cls.setClassLayout).toHaveBeenCalledWith('k1', ['board', 'assignments', 'progress', 'links', 'files', 'students']));
    const cards = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(cards.slice(0, 2)).toEqual(['לוח', 'מטלות']);
    fireEvent.click(screen.getByRole('button', { name: 'חזרה לסדר הרגיל' }));
    await waitFor(() => expect(cls.setClassLayout).toHaveBeenLastCalledWith('k1', null));
  });
  it('arranging: a refused save puts the old order back and says so', async () => {
    cls.setClassLayout.mockReturnValue(ok({ ok: false, reason: 'bad_layout' }));
    renderPage();
    await screen.findByText('נועה');
    fireEvent.click(screen.getByRole('button', { name: 'סידור הכרטיסים' }));
    fireEvent.keyDown(handleOf('לוח'), { key: 'ArrowUp' });
    expect(await screen.findByText('הסדר לא נשמר. אפשר לנסות שוב.')).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 })[0].textContent).toBe('מטלות');
  });
  it('arranging: dragging a card by its handle (finger) drops it in that place', async () => {
    cls.setClassLayout.mockReturnValue(ok({ ok: true }));
    renderPage();
    await screen.findByText('נועה');
    fireEvent.click(screen.getByRole('button', { name: 'סידור הכרטיסים' }));
    ['assignments', 'board', 'progress', 'links', 'files', 'students'].forEach((k, i) => {
      screen.getByTestId(`arrange-${k}`).getBoundingClientRect = () => ({ top: i * 50, bottom: i * 50 + 46, height: 46, left: 0, right: 300, width: 300 });
    });
    const h = handleOf('קבצים');
    fireEvent.pointerDown(h, { pointerId: 1, pointerType: 'touch', clientY: 223 });
    fireEvent.pointerMove(h, { pointerId: 1, pointerType: 'touch', clientY: 120 });
    fireEvent.pointerMove(h, { pointerId: 1, pointerType: 'touch', clientY: 10 });
    fireEvent.pointerUp(h, { pointerId: 1, pointerType: 'touch', clientY: 10 });
    await waitFor(() => expect(cls.setClassLayout).toHaveBeenCalledWith('k1', ['files', 'assignments', 'board', 'progress', 'links', 'students']));
  });
  it('assignments card: active only, late first, submitted counted among this class only; guided practice shows recipients', async () => {
    renderPage();
    expect(await screen.findByLabelText('הוגשו 1 מתוך 2')).toBeTruthy();
    expect(screen.queryByText('ישנה')).toBeNull(); // closed → only on the full screen
    const titles = screen.getAllByRole('link').map((l) => l.textContent).filter((x) => ['סדרות', 'פיתגורס', 'תרגול'].includes(x));
    expect(titles[0]).toBe('פיתגורס'); // late on top
    expect(screen.getByLabelText('עבר המועד')).toBeTruthy();
    expect(screen.getByLabelText('הוגשו 1 מתוך 2')).toBeTruthy();
    expect(screen.getByLabelText('הוגשו 0 מתוך 1')).toBeTruthy();
    expect(screen.getByLabelText('תלמיד אחד')).toBeTruthy();
  });
  it('board card shows the post itself, formatted; progress card summarises topics', async () => {
    renderPage();
    const bold = await screen.findByText('מבחן');
    expect(bold.tagName).toBe('STRONG');
    expect(bold.closest('li').textContent).toContain('מבחן ביום ראשון');
    expect(screen.getByLabelText('מוצמד')).toBeTruthy();
    expect(await screen.findByRole('img', { name: /נלמדו 0 מתוך 1 נושאים/ })).toBeTruthy();
    expect(screen.getByText('משוואות')).toBeTruthy(); // being learned now
  });
  it('full screen: assignments with closed ones folded, and a way back to the class', async () => {
    renderPage('/teacher/classes/k1/assignments');
    expect(await screen.findByRole('heading', { name: 'מטלות', level: 1 })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'יא׳ 1' }).getAttribute('href')).toBe('/teacher/classes/k1');
    expect(await screen.findByText('סדרות')).toBeTruthy();
    expect(screen.getByRole('button', { name: /מטלות שנסגרו/ })).toBeTruthy();
  });
  it('full screen: students — remove one and add one through the picker', async () => {
    renderPage('/teacher/classes/k1/students');
    fireEvent.click(await screen.findByRole('button', { name: 'הסרת נועה מהכיתה' }));
    await waitFor(() => expect(content.setClassMember).toHaveBeenCalledWith('k1', 's1', false));
    fireEvent.click(screen.getByRole('button', { name: 'הוספת תלמידים' }));
    expect(await screen.findByText(/אין קישור פעיל/)).toBeTruthy(); // the join link and roster open with it
    fireEvent.change(await screen.findByLabelText('בחירת תלמיד'), { target: { value: 's3' } });
    fireEvent.click(screen.getByRole('button', { name: 'הוספה' }));
    await waitFor(() => expect(content.setClassMember).toHaveBeenCalledWith('k1', 's3', true));
  });
  it('full screen: board (new post opens the composer) and progress (status can be changed)', async () => {
    renderPage('/teacher/classes/k1/board?new=1');
    expect(await screen.findByText('BOARD NEW')).toBeTruthy();
  });
  it('full screen: progress', async () => {
    renderPage('/teacher/classes/k1/progress');
    const sel = await screen.findByLabelText('סטטוס לימוד: משוואות');
    expect(sel.value).toBe('learning');
    fireEvent.change(sel, { target: { value: 'learned' } });
    await waitFor(() => expect(content.setTopicStatus).toHaveBeenCalledWith('k1', 't2', 'learned'));
  });
  it('the students card\'s add icon opens the join link and roster; deleting a class needs confirmation', async () => {
    renderPage('/teacher/classes/k1/students?add=1');
    expect(await screen.findByText(/אין קישור פעיל/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'רשימת תלמידים בכיתה' })).toBeTruthy();
    cleanup();
    renderPage();
    await screen.findByText('נועה');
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

describe('A private student\'s own page (M12 personal class)', () => {
  beforeEach(() => {
    cls.fetchClassInfo.mockReturnValue(ok({ id: 'kp1', title: 'גלי', course_id: 'c1', kind: 'personal', personal_student_id: 's3', course: { title: 'מתמטיקה' } }));
    content.fetchClasses.mockReturnValue(ok([{ id: 'kp1', kind: 'personal', members: [{ student_id: 's3' }] }]));
    cls.fetchPersonalAssignments.mockReturnValue(ok({ assignments: [{ id: 'a9', title: 'שברים', status: 'published', due_at: null }],
      recipients: [{ assignment_id: 'a9', student_id: 's3', submitted_at: null }] }));
    studentsApi.fetchStudentCourses.mockReturnValue(ok([{ student_id: 's3', course: { id: 'c1', title: 'מתמטיקה', is_archived: false } },
      { student_id: 's3', course: { id: 'c2', title: 'מדעי המחשב', is_archived: false } }]));
  });
  it('is titled with the student, has no students card, join link or TeacherApp, and switches between the student\'s courses', async () => {
    renderPage('/teacher/classes/kp1');
    expect(await screen.findByText('שברים')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'גלי', level: 1 })).toBeTruthy();
    expect(screen.getByText('תלמיד פרטי · מתמטיקה')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'לוח בקרה' }).getAttribute('href')).toBe('/teacher');
    const cards = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(cards).toEqual(['מטלות', 'לוח', 'התקדמות בחומר', 'קישורים', 'קבצים']);
    expect(screen.queryByRole('button', { name: 'פעולות נוספות' })).toBeNull(); // no TeacherApp, no delete
    expect(cls.taGroups).not.toHaveBeenCalled();
    expect(cls.fetchClassAssignments).not.toHaveBeenCalled(); // every assignment given to the student, however given
    expect(cls.fetchPersonalAssignments).toHaveBeenCalledWith('s3', 'c1');
    expect(screen.getByRole('link', { name: 'מטלה חדשה לתלמיד' }).getAttribute('href')).toBe('/teacher/assignments/new?course=c1&student=s3');
    const courses = screen.getByRole('list', { name: 'הקורסים של התלמיד' });
    expect(courses).toHaveTextContent('מתמטיקה');
    expect(screen.getByRole('link', { name: 'מדעי המחשב' }).getAttribute('href')).toBe('/teacher/private/s3?course=c2');
  });
  it('the students screen does not exist for a personal page', async () => {
    renderPage('/teacher/classes/kp1/students');
    expect(await screen.findByRole('heading', { name: 'גלי', level: 1 })).toBeTruthy();
  });
});

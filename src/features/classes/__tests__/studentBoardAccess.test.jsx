import { describe, expect, it, vi } from 'vitest';
import { render, screen, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useMyClassInCourse, useMyClassKind } from '../useMyClassInCourse';
import StudentBoardPage, { StudentClassHome } from '../StudentBoardPage';

let classes = [];
let posts = [];
let layout = null;
vi.mock('../classesApi', () => ({
  fetchMyClasses: () => Promise.resolve({ data: classes, error: null }),
  listPosts: () => Promise.resolve({ data: posts, error: null }),
  listClassLinks: () => Promise.resolve({ data: [], error: null }),
  fetchClassLayout: () => Promise.resolve({ data: { layout }, error: null }),
}));
vi.mock('../classFilesApi', async (orig) => ({ ...(await orig()), listClassFiles: () => Promise.resolve({ data: [], error: null }) }));
vi.mock('../../workspace/workspaceApi', () => ({ fetchMyAssignments: () => Promise.resolve({ data: [
  { id: 'a1', title: 'מטלה פתוחה', status: 'published', course_id: 'c1', due_at: null, total: 2, submitted: 1 },
  { id: 'a2', title: 'מטלה של קורס אחר', status: 'published', course_id: 'c2', due_at: null, total: 1, submitted: 0 },
], error: null }) }));
vi.mock('../../student/studentApi', () => ({ fetchSubjectMap: () => Promise.resolve({ data: {
  topics: [{ id: 't0', parent_id: null, title: 'פרק' }, { id: 't1', parent_id: 't0', title: 'נושא' }, { id: 't2', parent_id: 't0', title: 'עוד' }],
  statuses: new Map([['t1', 'learned']]),
}, error: null }) }));
vi.mock('../ClassBoard', () => ({ default: () => <p data-testid="board">board</p> }));
vi.mock('../../live/liveApi', () => ({ fetchLiveList: (id) => Promise.resolve({ data: id === 'k3' ? [{ id: 'lv9', title: 'שיעור במקצוע השני', status: 'live' }] : [], error: null }) }));
vi.mock('../../student/ActiveCourse', () => ({ useActiveCourse: () => ({ active: { id: 'c1', title: 'מתמטיקה' } }), useAdoptCourse: () => {} }));

describe('class board access', () => {
  it('hook: false without a class in the course (private student), true with one', async () => {
    classes = [];
    const a = renderHook(() => useMyClassInCourse('c1'));
    await new Promise((r) => setTimeout(r, 20)); expect(a.result.current).toBe(false);
    classes = [{ class_id: 'k1', course_id: 'c2' }];
    const b = renderHook(() => useMyClassInCourse('c1'));
    await new Promise((r) => setTimeout(r, 20)); expect(b.result.current).toBe(false);
    classes = [{ class_id: 'k1', course_id: 'c1' }];
    const c = renderHook(() => useMyClassInCourse('c1'));
    await waitFor(() => expect(c.result.current).toBe(true));
  });
  it('the old class address opens the home, which is the class page now', async () => {
    classes = [];
    render(<MemoryRouter initialEntries={['/student/board']}><Routes><Route path="/student" element={<p data-testid="home">home</p>} /><Route path="/student/board" element={<StudentBoardPage />} /></Routes></MemoryRouter>);
    expect(await screen.findByTestId('home')).toBeTruthy();
  });
  const routes = (path) => (
    <MemoryRouter initialEntries={[path]}><Routes>
      <Route path="/student" element={<StudentClassHome />} />
      <Route path="/student/board" element={<StudentBoardPage />} />
      <Route path="/student/board/:part" element={<StudentBoardPage />} />
    </Routes></MemoryRouter>
  );
  it('class page: a student in a class sees the cards of their own class, no classmates card', async () => {
    classes = [{ class_id: 'k1', course_id: 'c1', course_title: 'מ', class_title: 'י1' }];
    posts = [{ id: 'p1', body: 'שלום **כיתה**', pinned: false, created_at: '2026-12-01T10:00:00Z' }];
    render(routes('/student'));
    expect(await screen.findByRole('heading', { level: 1, name: 'י1' })).toBeTruthy();
    expect(await screen.findByText('מטלה פתוחה')).toBeTruthy();
    expect(screen.queryByText('מטלה של קורס אחר')).toBeNull();
    expect(await screen.findByText('שלום **כיתה**')).toBeTruthy(); // written before rich text: shown as typed, as on the board
    expect(await screen.findByRole('img', { name: 'נלמדו 1 מתוך 2 נושאים, בלימוד 0' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'תלמידים' })).toBeNull();
  });
  it('private student (M12): the personal page is titled for the student, not with the student\'s own name', async () => {
    classes = [{ class_id: 'kp1', course_id: 'c1', course_title: 'מ', class_title: 'נועה כהן', kind: 'personal' }];
    render(routes('/student'));
    expect(await screen.findByRole('heading', { level: 1, name: 'הדף האישי שלי' })).toBeTruthy();
    expect(screen.queryByText('נועה כהן')).toBeNull();
    const k = renderHook(() => useMyClassKind('c1'));
    await waitFor(() => expect(k.result.current).toBe('personal'));
    classes = [{ class_id: 'k1', course_id: 'c1' }];
    const r = renderHook(() => useMyClassKind('c1'));
    await waitFor(() => expect(r.result.current).toBe('class'));
    classes = [];
    const n = renderHook(() => useMyClassKind('c1'));
    await new Promise((res) => setTimeout(res, 20)); expect(n.result.current).toBe(null);
  });
  it('class page: the board comes first, the rest in the order the teacher set; a teacher-only card is skipped', async () => {
    classes = [{ class_id: 'k1', course_id: 'c1', course_title: 'מ', class_title: 'י1' }];
    layout = ['students', 'files', 'board'];
    render(routes('/student'));
    await screen.findByRole('heading', { level: 1, name: 'י1' });
    await waitFor(() => expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent))
      .toEqual(['לוח', 'קבצים', 'מטלות', 'התקדמות בחומר', 'קישורים']));
    layout = null;
  });
  it('a board notification link opens the class of its own course, even before that course is the active one', async () => {
    classes = [{ class_id: 'k1', course_id: 'c1', course_title: 'מ', class_title: 'י1' }, { class_id: 'k3', course_id: 'c2', course_title: 'מדמ', class_title: 'תכנות' }];
    render(routes('/student/board/board?course=c2'));
    expect(await screen.findByRole('link', { name: /תכנות/ })).toBeTruthy(); // the back link names the class
    expect(screen.queryByText('י1')).toBeNull();
  });
  it('class page: the board opens on its own screen', async () => {
    classes = [{ class_id: 'k1', course_id: 'c1', course_title: 'מ', class_title: 'י1' }];
    render(routes('/student/board/board'));
    expect(await screen.findByTestId('board')).toBeTruthy();
  });
  it('home with no class in the course: the same page with the student\'s assignments and progress only', async () => {
    classes = [{ class_id: 'k3', course_id: 'c2', course_title: 'מדמ', class_title: 'תכנות' }];
    render(routes('/student'));
    expect(await screen.findByRole('heading', { level: 1, name: 'מתמטיקה' })).toBeTruthy();
    expect(await screen.findByText('מטלה פתוחה')).toBeTruthy();
    await waitFor(() => expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['מטלות', 'התקדמות בחומר']));
    expect(screen.queryByRole('heading', { name: 'לוח' })).toBeNull();
  });
  it('home: a live lesson in a class of another course shows too', async () => {
    classes = [{ class_id: 'k1', course_id: 'c1', course_title: 'מ', class_title: 'י1' }, { class_id: 'k3', course_id: 'c2', course_title: 'מדמ', class_title: 'תכנות' }];
    render(routes('/student'));
    expect(await screen.findByText('שיעור במקצוע השני · מדמ')).toBeTruthy();
  });
});

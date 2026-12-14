import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { ActiveCourseProvider, CourseGate, CourseTabs, useActiveCourse, useAdoptCourse } from '../ActiveCourse';
import { clearActiveCourse, readActiveCourse } from '../../../lib/activeCourse';

vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
let courses = [];
vi.mock('../studentApi', () => ({ fetchMySubjects: () => Promise.resolve({ data: courses, error: null }) }));

const A = { id: 'c1', title: 'מתמטיקה' }; const B = { id: 'c2', title: 'מדעי המחשב' };
function Home() { const { active } = useActiveCourse(); return <p data-testid="home">{`בית:${active?.title}`}</p>; }
function MapPage() { const { courseId } = useParams(); useAdoptCourse(courseId); const { active } = useActiveCourse(); return <p data-testid="map">{`מפה:${active?.title}`}</p>; }
function Shell() { return <><CourseTabs /><CourseGate /></>; }
const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <ActiveCourseProvider>
      <Routes><Route element={<Shell />}>
        <Route path="/student" element={<Home />} /><Route path="/student/subjects/:courseId" element={<MapPage />} /><Route path="/student/board" element={<p data-testid="board">לוח</p>} /><Route path="/student/library" element={<p data-testid="lib">ספרייה</p>} />
      </Route></Routes>
    </ActiveCourseProvider>
  </MemoryRouter>,
);

beforeEach(() => { sessionStorage.clear(); });

describe('active course', () => {
  it('single course: entered directly, no picker and no tabs', async () => {
    courses = [A]; renderAt('/student');
    expect((await screen.findByTestId('home')).textContent).toBe('בית:מתמטיקה');
    expect(screen.queryByRole('tablist')).toBeNull();
  });
  it('several courses and no stored choice: a picker, no auto-pick; picking shows tabs and persists', async () => {
    courses = [A, B]; renderAt('/student');
    expect(await screen.findByRole('heading', { name: 'בחירת קורס' })).toBeTruthy();
    expect(screen.queryByTestId('home')).toBeNull(); expect(screen.queryByRole('tablist')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /מדעי המחשב/ }));
    expect(screen.getByTestId('home').textContent).toBe('בית:מדעי המחשב');
    expect(within(screen.getByRole('tablist')).getAllByRole('tab')).toHaveLength(2);
    expect(readActiveCourse('u1')).toBe('c2');
  });
  it('a stored course survives a refresh (no picker); tabs switch the course', async () => {
    courses = [A, B]; sessionStorage.setItem('hevanti.activeCourse:u1', 'c1'); renderAt('/student');
    expect((await screen.findByTestId('home')).textContent).toBe('בית:מתמטיקה');
    await userEvent.click(screen.getByRole('tab', { name: 'מדעי המחשב' }));
    expect(screen.getByTestId('home').textContent).toBe('בית:מדעי המחשב');
    expect(screen.getByRole('tab', { name: 'מדעי המחשב' }).getAttribute('aria-selected')).toBe('true');
  });
  it.each(['/student/board', '/student/library', '/student/subjects/c1'])('switching subject from %s goes to the home page', async (path) => {
    courses = [A, B]; sessionStorage.setItem('hevanti.activeCourse:u1', 'c1'); renderAt(path);
    await userEvent.click(await screen.findByRole('tab', { name: 'מדעי המחשב' }));
    expect((await screen.findByTestId('home')).textContent).toBe('בית:מדעי המחשב');
  });
  it('a direct link into a course skips the picker and makes that course active', async () => {
    courses = [A, B]; renderAt('/student/subjects/c2');
    await screen.findByTestId('map'); await waitFor(() => expect(screen.getByTestId('map').textContent).toBe('מפה:מדעי המחשב'));
    expect(readActiveCourse('u1')).toBe('c2');
  });
  it('a board notification link names its course: no picker; an unknown course still asks', async () => {
    courses = [A, B]; renderAt('/student/board?course=c2');
    expect(await screen.findByTestId('board')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'בחירת קורס' })).toBeNull();
    renderAt('/student/board?course=zzz'); // an unknown course still asks
    expect(await screen.findByRole('heading', { name: 'בחירת קורס' })).toBeTruthy();
  });
  it('a link to a course the student is not enrolled in does not change the active course', async () => {
    courses = [A, B]; sessionStorage.setItem('hevanti.activeCourse:u1', 'c1'); renderAt('/student/subjects/zzz');
    await screen.findByTestId('map'); await waitFor(() => expect(screen.getByTestId('map').textContent).toBe('מפה:מתמטיקה'));
  });
  it('sign-out clears the choice so the next login starts at the picker', () => {
    sessionStorage.setItem('hevanti.activeCourse:u1', 'c1'); clearActiveCourse();
    expect(readActiveCourse('u1')).toBeNull();
  });
});

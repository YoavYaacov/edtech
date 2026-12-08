import { describe, expect, it, vi } from 'vitest';
import { render, screen, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useMyClassInCourse } from '../useMyClassInCourse';
import StudentBoardPage from '../StudentBoardPage';

let classes = [];
vi.mock('../classesApi', () => ({ fetchMyClasses: () => Promise.resolve({ data: classes, error: null }) }));
vi.mock('../ClassBoard', () => ({ default: () => <p data-testid="board">board</p> }));
vi.mock('../../student/ActiveCourse', () => ({ useActiveCourse: () => ({ active: { id: 'c1' } }) }));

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
  it('board page: a student with no class here is sent home instead of an empty board', async () => {
    classes = [];
    render(<MemoryRouter initialEntries={['/student/board']}><Routes><Route path="/student" element={<p data-testid="home">home</p>} /><Route path="/student/board" element={<StudentBoardPage />} /></Routes></MemoryRouter>);
    expect(await screen.findByTestId('home')).toBeTruthy();
  });
  it('board page: a student in a class sees the board', async () => {
    classes = [{ class_id: 'k1', course_id: 'c1', course_title: 'מ', class_title: 'י1' }];
    render(<MemoryRouter initialEntries={['/student/board']}><Routes><Route path="/student/board" element={<StudentBoardPage />} /></Routes></MemoryRouter>);
    expect(await screen.findByTestId('board')).toBeTruthy();
  });
});

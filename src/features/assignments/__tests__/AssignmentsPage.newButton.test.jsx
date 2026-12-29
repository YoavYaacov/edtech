import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

vi.mock('../assignmentsApi', () => ({ fetchAssignments: vi.fn(async () => ({ data: [], error: null })) }));
vi.mock('../../content/contentApi', async (orig) => ({
  courseLanguageList: (await orig()).courseLanguageList,
  fetchCourses: vi.fn(async () => ({ data: [{ id: 'c1', title: 'מתמטיקה', is_archived: false }], error: null })),
}));

import AssignmentsPage from '../AssignmentsPage';

function Where() { const l = useLocation(); return <div data-testid="loc">{l.pathname}{l.search}</div>; }
const renderAt = (url) => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route path="/teacher/assignments" element={<AssignmentsPage />} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>);

describe('AssignmentsPage: one way to make an assignment', () => {
  it('has a single "new assignment" button, leading to the one form', async () => {
    renderAt('/teacher/assignments');
    const links = await screen.findAllByRole('link', { name: 'מטלה חדשה' });
    expect(links.every((a) => a.getAttribute('href') === '/teacher/assignments/new')).toBe(true);
    expect(screen.queryByRole('button', { name: /מנגנון חדש/ })).toBeNull();
    expect(screen.queryByLabelText('שם המטלה')).toBeNull(); // the old quick form is gone
  });

  it('an old ?new=1 link opens the one form and keeps what it prefilled', async () => {
    renderAt('/teacher/assignments?new=1&course=c1&student=s3');
    expect(await screen.findByTestId('loc')).toHaveTextContent('/teacher/assignments/new?course=c1&student=s3');
  });
});

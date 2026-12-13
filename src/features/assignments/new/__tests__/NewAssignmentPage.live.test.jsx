import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const m = vi.hoisted(() => ({ writable: true, create: vi.fn(), demo: false }));
vi.mock('../../assignmentsApi', () => ({ canWriteNewModel: vi.fn(async () => m.writable), createNewModelAssignment: m.create }));
vi.mock('../../../content/contentApi', () => ({ fetchCourses: vi.fn(async () => ({ data: [{ id: 'c1', title: 'מתמטיקה', is_archived: false }], error: null })) }));
vi.mock('../../../lessons/lessonsApi', () => ({ fetchClassesOf: vi.fn(async () => ({ data: [{ id: 'k1', title: 'י׳1' }], error: null })) }));
vi.mock('../../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 't1' } }) }));
vi.mock('../../../../demo/demoMode', () => ({ isDemoActive: () => m.demo }));

import NewAssignmentPage from '../NewAssignmentPage';

function Where() { const l = useLocation(); return <div data-testid="loc">{l.pathname}{l.state?.recipientsFailed ? ' failed' : ''}</div>; }
const renderPage = () => render(
  <MemoryRouter initialEntries={['/teacher/assignments/new']}>
    <Routes>
      <Route path="/teacher/assignments/new" element={<NewAssignmentPage />} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>);

beforeEach(() => { m.writable = true; m.demo = false; m.create.mockReset(); });

describe('NewAssignmentPage outside demo', () => {
  it('redirects to the assignments list while the database does not accept the new columns', async () => {
    m.writable = false;
    renderPage();
    expect(await screen.findByTestId('loc')).toHaveTextContent('/teacher/assignments');
    expect(m.create).not.toHaveBeenCalled();
  });

  it('saves the draft for real and opens it, without the demo note', async () => {
    m.create.mockResolvedValue({ data: { id: 'a9' }, error: null });
    renderPage();
    const name = await screen.findByLabelText('שם המטלה');
    expect(screen.queryByText('הדגמה בלבד — דבר אינו נשמר.')).toBeNull();
    fireEvent.change(name, { target: { value: 'שברים' } });
    fireEvent.click(await screen.findByRole('radio', { name: /תרגול מודרך/ }));
    fireEvent.click(await screen.findByLabelText('י׳1'));
    fireEvent.click(screen.getByRole('button', { name: 'יצירת מטלה' }));
    expect(await screen.findByTestId('loc')).toHaveTextContent('/teacher/assignments/a9');
    const [owner, args] = m.create.mock.calls[0];
    expect(owner).toBe('t1');
    expect(args).toMatchObject({ courseId: 'c1', title: 'שברים', classIds: ['k1'], columns: { kind: 'guided' } });
  });

  it('opens the saved draft with a warning when the classes were not assigned', async () => {
    m.create.mockResolvedValue({ data: { id: 'a9' }, error: { message: 'closed' }, partial: true });
    renderPage();
    fireEvent.change(await screen.findByLabelText('שם המטלה'), { target: { value: 'x' } });
    fireEvent.click(await screen.findByRole('radio', { name: /תרגול מודרך/ }));
    fireEvent.click(screen.getByRole('button', { name: 'יצירת מטלה' }));
    expect(await screen.findByTestId('loc')).toHaveTextContent('/teacher/assignments/a9 failed');
  });

  it('stays on the form and says so when saving fails', async () => {
    m.create.mockResolvedValue({ data: null, error: { message: 'no' } });
    renderPage();
    fireEvent.change(await screen.findByLabelText('שם המטלה'), { target: { value: 'x' } });
    fireEvent.click(await screen.findByRole('radio', { name: /תרגול מודרך/ }));
    fireEvent.click(screen.getByRole('button', { name: 'יצירת מטלה' }));
    expect(await screen.findByText('המטלה לא נשמרה. אפשר לנסות שוב.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'יצירת מטלה' })).not.toBeDisabled());
  });
});

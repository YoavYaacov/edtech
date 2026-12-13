import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const m = vi.hoisted(() => ({ writable: true, create: vi.fn(), demo: false, course: null }));
vi.mock('../../assignmentsApi', () => ({ canWriteNewModel: vi.fn(async () => m.writable), createNewModelAssignment: m.create }));
vi.mock('../../../content/contentApi', async (orig) => ({
  courseLanguageList: (await orig()).courseLanguageList,
  fetchCourses: vi.fn(async () => ({ data: [m.course ?? { id: 'c1', title: 'מתמטיקה', is_archived: false }], error: null })),
}));
vi.mock('../../../lessons/lessonsApi', () => ({ fetchClassesOf: vi.fn(async () => ({ data: [{ id: 'k1', title: 'י׳1' }], error: null })) }));
vi.mock('../../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 't1' } }) }));
vi.mock('../../../../demo/demoMode', () => ({ isDemoActive: () => m.demo }));

import NewAssignmentPage from '../NewAssignmentPage';

function Where() { const l = useLocation(); return <div data-testid="loc">{l.pathname}{l.state?.recipientsFailed ? ' failed' : ''}{l.state?.languageMismatch ? ' language' : ''}</div>; }
const renderPage = () => render(
  <MemoryRouter initialEntries={['/teacher/assignments/new']}>
    <Routes>
      <Route path="/teacher/assignments/new" element={<NewAssignmentPage />} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>);

beforeEach(() => { m.writable = true; m.demo = false; m.course = null; m.create.mockReset(); });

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

  it('sends no language for a single-language course', async () => {
    m.create.mockResolvedValue({ data: { id: 'a9' }, error: null });
    renderPage();
    fireEvent.change(await screen.findByLabelText('שם המטלה'), { target: { value: 'x' } });
    expect(screen.queryByLabelText('שפת המטלה')).toBeNull();
    fireEvent.click(await screen.findByRole('radio', { name: /תרגול מודרך/ }));
    fireEvent.click(screen.getByRole('button', { name: 'יצירת מטלה' }));
    await screen.findByTestId('loc');
    expect(m.create.mock.calls[0][1].language).toBeUndefined();
  });

  it('lets the teacher pick the language in a multi-language course, primary by default', async () => {
    m.course = { id: 'c1', title: 'מדמ"ח', is_archived: false, programming_language: 'java', course_languages: [{ programming_language: 'java' }, { programming_language: 'python' }] };
    m.create.mockResolvedValue({ data: { id: 'a9' }, error: { message: 'recipient_language_mismatch' }, partial: true });
    renderPage();
    fireEvent.change(await screen.findByLabelText('שם המטלה'), { target: { value: 'x' } });
    const picker = screen.getByLabelText('שפת המטלה');
    expect(picker).toHaveValue('java');
    fireEvent.change(picker, { target: { value: 'python' } });
    fireEvent.click(await screen.findByRole('radio', { name: /תרגול מודרך/ }));
    fireEvent.click(screen.getByRole('button', { name: 'יצירת מטלה' }));
    expect(await screen.findByTestId('loc')).toHaveTextContent('/teacher/assignments/a9 failed language');
    expect(m.create.mock.calls[0][1].language).toBe('python');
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

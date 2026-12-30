import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const m = vi.hoisted(() => ({ create: vi.fn(), demo: false, course: null, enrolled: [] }));
vi.mock('../../assignmentsApi', () => ({ createNewModelAssignment: m.create, DEFAULT_INSTRUCTIONS_MD: 'בהצלחה!' }));
vi.mock('../../../content/contentApi', async (orig) => ({
  courseLanguageList: (await orig()).courseLanguageList,
  fetchCourses: vi.fn(async () => ({ data: [m.course ?? { id: 'c1', title: 'מתמטיקה', is_archived: false }], error: null })),
  fetchEnrollments: vi.fn(async () => ({ data: m.enrolled, error: null })),
}));
vi.mock('../../../lessons/lessonsApi', () => ({ fetchClassesOf: vi.fn(async () => ({ data: [{ id: 'k1', title: 'י׳1', kind: 'class', members: [{ student_id: 's1' }] },
  { id: 'kp2', title: 'אורי', kind: 'personal', members: [{ student_id: 's2' }] }], error: null })) }));
vi.mock('../../../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 't1' } }) }));
vi.mock('../../../../demo/demoMode', () => ({ isDemoActive: () => m.demo }));

import NewAssignmentPage from '../NewAssignmentPage';

function Where() { const l = useLocation(); return <div data-testid="loc">{l.pathname}{l.state?.recipientsFailed ? ' failed' : ''}{l.state?.languageMismatch ? ' language' : ''}</div>; }
const renderPage = (url = '/teacher/assignments/new') => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route path="/teacher/assignments/new" element={<NewAssignmentPage />} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>);

beforeEach(() => { m.demo = false; m.course = null; m.enrolled = []; m.create.mockReset(); });

describe('NewAssignmentPage outside demo', () => {
  it('recipients: classes and private students in two groups; a personal page is not offered as a class (M12)', async () => {
    m.create.mockResolvedValue({ data: { id: 'a9' }, error: null });
    m.enrolled = [{ student: { id: 's1', full_name: 'נועה' } }, { student: { id: 's2', full_name: 'אורי' } }];
    renderPage('/teacher/assignments/new?course=c1&student=s2');
    const priv = await screen.findByRole('group', { name: 'תלמידים פרטיים' });
    expect(screen.getByRole('group', { name: 'כיתות' })).toHaveTextContent('י׳1');
    expect(screen.getByRole('group', { name: 'כיתות' })).not.toHaveTextContent('אורי');
    expect(priv).toHaveTextContent('אורי');
    expect(priv).not.toHaveTextContent('נועה'); // in a class: not private
    expect(screen.getByLabelText('אורי')).toBeChecked(); // came from the student's page
    expect(screen.getByText('נבחרו: תלמיד פרטי אחד')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('שם המטלה'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('radio', { name: /תרגול מודרך/ }));
    fireEvent.click(screen.getByLabelText('י׳1'));
    fireEvent.click(screen.getByRole('button', { name: 'יצירת מטלה' }));
    await screen.findByTestId('loc');
    expect(m.create.mock.calls[0][1]).toMatchObject({ classIds: ['k1'], privateIds: ['s2'] });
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

  it('shows each kind as an icon and name, with the explanation in its accessible name', async () => {
    renderPage();
    const guided = await screen.findByRole('radio', { name: /תרגול מודרך.*בלי חובת הגשה, מעקב התקדמות וקשיים/ });
    expect(guided.querySelector('svg')).not.toBeNull();
  });
  it('is the one easy form: due a week ahead at 23:59 and the default instructions prefilled, so a submission saves with just a name', async () => {
    m.create.mockResolvedValue({ data: { id: 'a9' }, error: null });
    renderPage();
    fireEvent.change(await screen.findByLabelText('שם המטלה'), { target: { value: 'x' } });
    expect(screen.getByLabelText('מועד הגשה').value).toMatch(/T23:59$/);
    fireEvent.click(screen.getByRole('button', { name: 'יצירת מטלה' }));
    expect(await screen.findByTestId('loc')).toHaveTextContent('/teacher/assignments/a9');
    const args = m.create.mock.calls[0][1];
    expect(args.columns.kind).toBe('submission');
    const due = new Date(args.columns.due_at);
    expect(due.getHours()).toBe(23);
    const weekAhead = new Date();
    weekAhead.setDate(weekAhead.getDate() + 7);
    expect(due.toDateString()).toBe(weekAhead.toDateString());
    expect(args.instructions).toMatch(/בהצלחה/);
  });

  it('a class link preselects that class', async () => {
    m.create.mockResolvedValue({ data: { id: 'a9' }, error: null });
    renderPage('/teacher/assignments/new?course=c1&class=k1');
    expect(await screen.findByLabelText('י׳1')).toBeChecked();
  });

  it('never shows the old demo-only summary; demo mode saves through the same path', async () => {
    m.demo = true;
    m.create.mockResolvedValue({ data: { id: 'a9' }, error: null });
    renderPage();
    fireEvent.change(await screen.findByLabelText('שם המטלה'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'יצירת מטלה' }));
    expect(await screen.findByTestId('loc')).toHaveTextContent('/teacher/assignments/a9');
  });
});

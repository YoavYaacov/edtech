import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const st = vi.hoisted(() => ({ saved: [], parts: [] }));
vi.mock('../questionImagesApi', async (orig) => ({
  ...(await orig()),
  probeQuestionImages: vi.fn(async () => ({ data: false, error: null })),
  fetchQuestionImages: vi.fn(async () => ({ data: [], error: null })),
  removeUnusedImageFiles: vi.fn(async () => {}),
}));
vi.mock('../questionsApi', async (orig) => ({
  ...(await orig()),
  fetchQuestion: vi.fn(async () => ({ data: { id: 'q1', title: 'שאלה', course_id: 'c1', question_type: 'text', programming_language: null, is_language_neutral: false,
    difficulty: 'intermediate', status: 'ready', source_type: 'original', source_year: null, source_exam: '', tags: [],
    body_md: 'בכד יש כדורים.\r\n\r\n**א.** כמה כדורים?\r\n\r\n**ב.** מה ההסתברות?', starter_code: '',
    question_topics: [], question_hints: [{ level: 1, content_md: 'סמנו r.' }, { level: 2, content_md: 'סעיף ב: בייס.' }],
    question_solutions: { explanation_md: '**א.** 18.\n\n**ב.** בייס.', final_answer_md: '**א.** 18 **ב.** 1/6', solution_code: '' },
    question_teacher_notes: null }, error: null })),
  probeFinalAnswerField: vi.fn(async () => ({ data: true, error: null })),
  probeQuestionParts: vi.fn(async () => ({ data: true, error: null })),
  fetchQuestionParts: vi.fn(async () => ({ data: st.parts, error: null })),
  courseHasCodeQuestions: vi.fn(async () => ({ data: false, error: null })),
  saveQuestion: vi.fn(async (payload) => { st.saved.push(payload); return { data: 'q1', error: null }; }),
  saveQuestionParts: vi.fn(async (_id, parts) => { st.savedParts = parts; return { data: { ids: parts.map((_, i) => `p${i}`) }, error: null }; }),
}));
vi.mock('../../content/contentApi', async (orig) => ({
  ...(await orig()),
  fetchCourses: vi.fn(async () => ({ data: [{ id: 'c1', title: 'מתמטיקה', code: 'M', programming_language: null }], error: null })),
  fetchTopics: vi.fn(async () => ({ data: [], error: null })),
}));
vi.mock('../VariantsPanel', () => ({ default: () => null }));
vi.mock('../SourceCard', () => ({ default: () => null }));
vi.mock('../TopicPicker', () => ({ default: () => null }));

import QuestionEditorPage from '../QuestionEditorPage';

if (typeof Range !== 'undefined') { Range.prototype.getClientRects ??= () => []; Range.prototype.getBoundingClientRect ??= () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }); }
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; };

const mount = () => render(<MemoryRouter initialEntries={['/teacher/questions/q1']}><Routes>
  <Route path="/teacher/questions/:questionId" element={<QuestionEditorPage />} />
  <Route path="/teacher/questions" element={<p>בנק</p>} /></Routes></MemoryRouter>);

beforeEach(() => { cleanup(); st.saved = []; st.parts = []; st.savedParts = null; });

const twoParts = () => [
  { id: 'p1', position: 0, label: '', body_md: 'כמה כדורים?', points: null, question_part_hints: [{ level: 1, content_md: 'רמז' }],
    question_part_solutions: { final_answer_md: '18', explanation_md: '', solution_code: '' }, question_part_images: [] },
  { id: 'p2', position: 1, label: '', body_md: 'מה ההסתברות?', points: null, question_part_hints: [], question_part_solutions: null, question_part_images: [] },
];

// Opens a part field (they open as a rendered preview) and returns its textarea.
async function openField(text) {
  const previews = await screen.findAllByTestId('md-preview');
  const view = previews.find((el) => el.textContent.includes(text));
  fireEvent.click(view.querySelector('p') ?? view);
  return screen.getByDisplayValue(text);
}

describe('editing a part (regression: typing or pasting into a part turned the page white)', () => {
  it('typing into a part body keeps the page and saves the text', async () => {
    st.parts = twoParts();
    mount();
    const box = await openField('כמה כדורים?');
    fireEvent.change(box, { target: { value: 'כמה כדורים יש בכד?' } });
    expect(screen.getByDisplayValue('כמה כדורים יש בכד?')).toBeInTheDocument();
    expect(screen.getAllByText('יש שינויים שלא נשמרו').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שאלה' }));
    await screen.findByText('בנק');
    expect(st.savedParts.map((p) => p.body_md)).toEqual(['כמה כדורים יש בכד?', 'מה ההסתברות?']);
  });

  it('pasting formatted text (Word / Google Docs) into a part body becomes Markdown, without a crash', async () => {
    st.parts = twoParts();
    mount();
    const box = await openField('מה ההסתברות?');
    box.setSelectionRange(box.value.length, box.value.length);
    fireEvent.paste(box, { clipboardData: { getData: (k) => (k === 'text/html' ? '<p>חשבו <b>בדיוק</b></p>' : 'חשבו בדיוק') } });
    await waitFor(() => expect(screen.getByDisplayValue(/חשבו \*\*בדיוק\*\*/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שאלה' }));
    await screen.findByText('בנק');
    expect(st.savedParts[1].body_md).toMatch(/\*\*בדיוק\*\*/);
  });

  it('typing into a part hint, final answer and explanation saves strings', async () => {
    st.parts = twoParts();
    mount();
    await screen.findAllByTestId('md-preview');
    fireEvent.click((await screen.findAllByText('רמזים, תשובה ופתרון'))[0].closest('button'));
    fireEvent.change(await openField('רמז'), { target: { value: 'רמז חדש' } });
    fireEvent.change(await openField('18'), { target: { value: '18 כדורים' } });
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שאלה' }));
    await screen.findByText('בנק');
    expect(st.savedParts[0].hints).toEqual([{ level: 1, content_md: 'רמז חדש' }]);
    expect(st.savedParts[0].solution.final_answer_md).toBe('18 כדורים');
  });
});

describe('unsaved work is kept in this browser (local draft)', () => {
  beforeEach(() => localStorage.clear());

  it('keeps typed part text, offers it back after the page is opened again, and restores it', async () => {
    st.parts = twoParts();
    const first = mount();
    fireEvent.change(await openField('כמה כדורים?'), { target: { value: 'טקסט שלא נשמר' } });
    expect(JSON.parse(localStorage.getItem('hevanti.questionDraft.v1:q1')).parts[0].body_md).toBe('טקסט שלא נשמר');
    first.unmount(); // e.g. the tab was closed or the page crashed

    mount();
    const notice = await screen.findByTestId('draft-notice');
    expect(notice).toHaveTextContent('יש שינויים שלא נשמרו מ־');
    fireEvent.click(within(notice).getByRole('button', { name: 'שחזור' }));
    expect(screen.queryByTestId('draft-notice')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שאלה' }));
    await screen.findByText('בנק');
    expect(st.savedParts[0].body_md).toBe('טקסט שלא נשמר');
    expect(localStorage.getItem('hevanti.questionDraft.v1:q1')).toBeNull();
  });

  it('discarding the draft keeps the saved version and removes the draft', async () => {
    st.parts = twoParts();
    const first = mount();
    fireEvent.change(await openField('כמה כדורים?'), { target: { value: 'טיוטה' } });
    first.unmount();
    mount();
    fireEvent.click(within(await screen.findByTestId('draft-notice')).getByRole('button', { name: 'מחיקה' }));
    expect(screen.queryByTestId('draft-notice')).toBeNull();
    expect(localStorage.getItem('hevanti.questionDraft.v1:q1')).toBeNull();
    expect((await screen.findAllByTestId('md-preview')).some((el) => el.textContent.includes('כמה כדורים?'))).toBe(true);
  });

  it('offers nothing when there is no draft or it matches what is saved', async () => {
    st.parts = twoParts();
    mount();
    await screen.findAllByTestId('md-preview');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('draft-notice')).toBeNull();
  });
});

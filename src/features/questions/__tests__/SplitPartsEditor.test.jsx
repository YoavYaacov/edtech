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

describe('splitting a question into parts in the editor', () => {
  it('offers the split, shows what goes where, and saves the parts with the shared stem', async () => {
    mount();
    const offer = await screen.findByRole('button', { name: 'פיצול לסעיפים' });
    expect(screen.getByText(/בנוסח השאלה יש 2 סעיפים/)).toBeInTheDocument();
    fireEvent.click(offer);
    const dialog = screen.getByText('פיצול ל־2 סעיפים').closest('dialog');
    expect(dialog.open).toBe(true);
    expect(within(dialog).getByText(/כמה כדורים\?/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'פיצול', hidden: true }));

    await screen.findByRole('button', { name: 'ביטול הפיצול' });
    expect(screen.queryByRole('button', { name: 'פיצול לסעיפים' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שאלה' }));
    await screen.findByText('בנק');
    expect(st.saved[0].body_md).toBe('בכד יש כדורים.');
    expect(st.savedParts.map((p) => p.body_md)).toEqual(['כמה כדורים?', 'מה ההסתברות?']);
    expect(st.savedParts[0].solution.final_answer_md).toBe('18');
    expect(st.savedParts[1].hints).toEqual([{ level: 1, content_md: 'סעיף ב: בייס.' }]);
  });

  it('can be undone before saving', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'פיצול לסעיפים' }));
    fireEvent.click(within(screen.getByText('פיצול ל־2 סעיפים').closest('dialog')).getByRole('button', { name: 'פיצול', hidden: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'ביטול הפיצול' }));
    await screen.findByRole('button', { name: 'פיצול לסעיפים' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'שמירת שאלה' })).toBeDisabled());
  });

  it('is not offered when the question already has parts', async () => {
    st.parts = [{ id: 'p1', position: 0, label: '', body_md: 'קיים', points: null, question_part_hints: [], question_part_solutions: null, question_part_images: [] }];
    mount();
    await screen.findByDisplayValue('קיים');
    expect(screen.queryByRole('button', { name: 'פיצול לסעיפים' })).toBeNull();
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const st = vi.hoisted(() => ({ question: null, probe: true }));
vi.mock('../questionsApi', () => ({
  fetchQuestion: vi.fn(async () => ({ data: st.question, error: null })),
  probeFinalAnswerField: vi.fn(async () => ({ data: st.probe, error: null })),
  courseHasCodeQuestions: vi.fn(async () => ({ data: false, error: null })),
  saveQuestion: vi.fn(async () => ({ data: 'new-id', error: null })),
}));
vi.mock('../../content/contentApi', async (orig) => ({
  ...(await orig()),
  fetchCourses: vi.fn(async () => ({ data: [{ id: 'c1', title: 'מתמטיקה', code: 'MATH', programming_language: null }, { id: 'c2', title: 'מדעי המחשב', code: 'CS', programming_language: 'java' }], error: null })),
  fetchTopics: vi.fn(async () => ({ data: [], error: null })),
}));
vi.mock('../VariantsPanel', () => ({ default: () => null }));
vi.mock('../SourceCard', () => ({ default: () => null }));
vi.mock('../TopicPicker', () => ({ default: () => null }));
import QuestionEditorPage from '../QuestionEditorPage';

if (typeof Range !== 'undefined') { Range.prototype.getClientRects ??= () => []; Range.prototype.getBoundingClientRect ??= () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }); }
const row = (o = {}) => ({ id: 'q1', title: 'שאלה', course_id: 'c1', question_type: 'text', programming_language: null, is_language_neutral: false, difficulty: 'intermediate', status: 'ready',
  source_type: 'original', source_year: null, source_exam: '', tags: [], body_md: 'גוף', starter_code: '', question_topics: [], question_hints: [], question_solutions: null, question_teacher_notes: null, ...o });
const mount = (path) => render(<MemoryRouter initialEntries={[path]}><Routes>
  <Route path="/teacher/questions/new" element={<QuestionEditorPage key="new" />} /><Route path="/teacher/questions/:questionId" element={<QuestionEditorPage />} /></Routes></MemoryRouter>);

let errSpy;
beforeEach(() => { errSpy = vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { const bad = errSpy.mock.calls.map((c) => String(c[0])).filter((m) => !/not wrapped in act|scrollTo|Not implemented/.test(m)); cleanup(); errSpy.mockRestore(); expect(bad).toEqual([]); });
const finalField = () => screen.queryAllByText('תשובה סופית', { exact: false }).length > 0;

describe('teacher question editor — render matrix', () => {
  it('new question renders', async () => { st.probe = true; mount('/teacher/questions/new'); await waitFor(() => expect(screen.getAllByRole('heading').length).toBeGreaterThan(1)); });
  for (const type of ['text', 'code', 'tracing']) for (const sol of [null, { solution_code: 'x', explanation_md: 'e' }, [{ solution_code: '', explanation_md: '', final_answer_md: '42' }]]) {
    it(`existing ${type} question, solution=${JSON.stringify(sol)?.slice(0, 30)} renders`, async () => {
      st.probe = true; st.question = row({ question_type: type, question_solutions: sol, programming_language: type === 'code' ? 'java' : null, course_id: type === 'code' ? 'c2' : 'c1' });
      mount('/teacher/questions/q1'); await waitFor(() => expect(screen.getAllByRole('heading').length).toBeGreaterThan(1));
    });
  }
  it('final-answer section is shown only when the database has the column', async () => {
    st.question = row(); st.probe = true; mount('/teacher/questions/q1'); await waitFor(() => expect(finalField()).toBe(true)); cleanup();
    st.probe = false; mount('/teacher/questions/q1'); await waitFor(() => expect(screen.getAllByRole('heading').length).toBeGreaterThan(1)); expect(finalField()).toBe(false);
  });
  it('question not found', async () => { st.question = null; mount('/teacher/questions/zzz'); await waitFor(() => expect(document.body.textContent.length).toBeGreaterThan(0)); });
});

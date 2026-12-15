import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// ---- shared mocks -------------------------------------------------------------------------------------------------
const st = vi.hoisted(() => ({ probe: true, images: [], calls: [], save: 'q1', apply: { failed: 0 } }));
vi.mock('../questionImagesApi', async (orig) => ({
  ...(await orig()),
  probeQuestionImages: vi.fn(async () => ({ data: st.probe, error: null })),
  fetchQuestionImages: vi.fn(async () => ({ data: st.images, error: null })),
  applyImageChanges: vi.fn(async (...a) => { st.calls.push(a); return st.apply; }),
  signImageUrls: vi.fn(async (paths) => ({ data: Object.fromEntries(paths.map((p) => [p, `https://img.test/${p}`])), error: null })),
}));
vi.mock('../imageFile', async (orig) => ({
  ...(await orig()),
  prepareImage: vi.fn(async (f) => (f.type === 'image/gif' ? { ok: false, reason: 'type' }
    : f.size > 10 ? { ok: false, reason: 'size' } : { ok: true, blob: f, type: f.type, width: 40, height: 20, url: `blob:${f.name}` })),
}));
vi.mock('../questionsApi', () => ({
  fetchQuestion: vi.fn(async () => ({ data: { id: 'q1', title: 'שאלה', course_id: 'c1', question_type: 'text', programming_language: null, is_language_neutral: false,
    difficulty: 'intermediate', status: 'ready', source_type: 'original', source_year: null, source_exam: '', tags: [], body_md: 'גוף', starter_code: '',
    question_topics: [], question_hints: [], question_solutions: null, question_teacher_notes: null }, error: null })),
  probeFinalAnswerField: vi.fn(async () => ({ data: false, error: null })),
  courseHasCodeQuestions: vi.fn(async () => ({ data: false, error: null })),
  saveQuestion: vi.fn(async () => ({ data: st.save, error: null })),
}));
vi.mock('../../content/contentApi', async (orig) => ({
  ...(await orig()),
  fetchCourses: vi.fn(async () => ({ data: [{ id: 'c1', title: 'מתמטיקה', code: 'M', programming_language: null }], error: null })),
  fetchTopics: vi.fn(async () => ({ data: [], error: null })),
}));
vi.mock('../VariantsPanel', () => ({ default: () => null }));
vi.mock('../SourceCard', () => ({ default: () => null }));
vi.mock('../TopicPicker', () => ({ default: () => null }));

import QuestionImagesEditor from '../QuestionImagesEditor';
import QuestionEditorPage from '../QuestionEditorPage';
import QuestionImages from '../../../components/media/QuestionImages';

if (typeof Range !== 'undefined') { Range.prototype.getClientRects ??= () => []; Range.prototype.getBoundingClientRect ??= () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }); }
const file = (name, type = 'image/png', size = 4) => new File(['x'.repeat(size)], name, { type });
const pickFiles = (files) => fireEvent.change(screen.getByTestId('question-image-input'), { target: { files } });

function Harness({ initial = [], onList = () => {} }) {
  const [items, setItems] = useState(initial);
  return <QuestionImagesEditor items={items} onChange={(l) => { setItems(l); onList(l); }} />;
}

beforeEach(() => { cleanup(); st.probe = true; st.images = []; st.calls = []; st.save = 'q1'; st.apply = { failed: 0 }; });

describe('QuestionImagesEditor', () => {
  it('adds picked images with an empty description field each', async () => {
    let last = []; render(<Harness onList={(l) => { last = l; }} />);
    pickFiles([file('a.png'), file('b.jpg', 'image/jpeg')]);
    await waitFor(() => expect(last.length).toBe(2));
    expect(screen.getByLabelText('תיאור תמונה 1')).toHaveValue('');
    expect(screen.getByLabelText('תיאור תמונה 2')).toBeInTheDocument();
  });

  it('refuses a fourth image and says why', async () => {
    let last = []; render(<Harness onList={(l) => { last = l; }} />);
    pickFiles([file('a.png'), file('b.png'), file('c.png'), file('d.png')]);
    await waitFor(() => expect(last.length).toBe(3));
    expect(screen.getByRole('alert')).toHaveTextContent('עד 3 תמונות');
    expect(screen.getByRole('button', { name: 'הוספת תמונה' })).toBeDisabled();
  });

  it('explains a wrong type and an over-size file', async () => {
    render(<Harness />);
    pickFiles([file('a.gif', 'image/gif')]);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('PNG, JPEG או WebP'));
    pickFiles([file('big.png', 'image/png', 50)]);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('גדולה מדי'));
  });

  it('removing a saved image marks it; removing a new one drops it', async () => {
    let last = []; render(<Harness initial={[{ key: 'i1', id: 'i1', path: 'p/1.png', alt_text: 'משולש' }]} onList={(l) => { last = l; }} />);
    pickFiles([file('n.png')]);
    await waitFor(() => expect(last.length).toBe(2));
    const removes = screen.getAllByRole('button', { name: 'הסרה' });
    fireEvent.click(removes[1]); // the new one
    expect(last).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'הסרה' }));
    expect(last).toEqual([expect.objectContaining({ id: 'i1', removed: true })]);
    expect(screen.queryByLabelText('תיאור תמונה 1')).toBeNull();
  });

  it('replacing keeps the place and the description', async () => {
    let last = [];
    render(<Harness initial={[{ key: 'i1', id: 'i1', path: 'p/1.png', alt_text: 'א' }, { key: 'i2', id: 'i2', path: 'p/2.png', alt_text: 'ב' }]} onList={(l) => { last = l; }} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'החלפה' })[0]);
    pickFiles([file('r.png')]);
    await waitFor(() => expect(last.length).toBe(3));
    const shown = last.filter((x) => !x.removed);
    expect(shown.map((x) => x.id ?? 'new')).toEqual(['new', 'i2']);
    expect(shown[0].alt_text).toBe('א');
    expect(last.find((x) => x.id === 'i1').removed).toBe(true);
  });
});

describe('QuestionImagesEditor: paste and drag-and-drop', () => {
  const clip = (files, text = '') => ({ files, types: files.length ? ['Files'] : [], getData: (k) => (k === 'text/plain' ? text : '') });
  it('Ctrl+V of an image adds it at once, with its preview', async () => {
    let last = []; render(<Harness onList={(l) => { last = l; }} />);
    fireEvent.paste(document.body, { clipboardData: clip([file('shot.png')]) });
    await waitFor(() => expect(last.length).toBe(1));
    expect(last[0]).toEqual(expect.objectContaining({ url: 'blob:shot.png', type: 'image/png' }));
    expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:shot.png');
    expect(screen.getByText('התמונה נוספה. היא תישמר יחד עם השאלה.')).toBeInTheDocument();
  });
  it('a paste of text with a picture (Word, Excel) into a text field stays a text paste', async () => {
    let calls = 0; render(<><textarea aria-label="גוף" /><Harness onList={() => { calls += 1; }} /></>);
    fireEvent.paste(screen.getByLabelText('גוף'), { clipboardData: clip([file('cells.png')], 'a\tb') });
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toBe(0);
  });
  it('an image pasted inside the text field (no text with it) is still added', async () => {
    let last = []; render(<><textarea aria-label="גוף" /><Harness onList={(l) => { last = l; }} /></>);
    fireEvent.paste(screen.getByLabelText('גוף'), { clipboardData: clip([file('p.png')]) });
    await waitFor(() => expect(last.length).toBe(1));
  });
  it('dropping files adds them, keeps the limit and explains a wrong type', async () => {
    let last = []; render(<Harness onList={(l) => { last = l; }} />);
    const zone = screen.getByTestId('question-image-drop');
    const dt = { files: [file('a.png'), file('b.gif', 'image/gif')], types: ['Files'] };
    fireEvent.dragEnter(zone, { dataTransfer: dt });
    expect(zone).toHaveAttribute('data-dragging');
    expect(screen.getByText('שחררו כדי להוסיף את התמונה')).toBeInTheDocument();
    fireEvent.drop(zone, { dataTransfer: dt });
    await waitFor(() => expect(last.length).toBe(1));
    expect(zone).not.toHaveAttribute('data-dragging');
    expect(screen.getByRole('alert')).toHaveTextContent('PNG, JPEG או WebP');
    fireEvent.drop(zone, { dataTransfer: { files: [file('c.png'), file('d.png'), file('e.png')], types: ['Files'] } });
    await waitFor(() => expect(last.length).toBe(3));
    expect(screen.getByRole('alert')).toHaveTextContent('עד 3 תמונות');
  });
});

describe('QuestionImagesEditor inside a part', () => {
  const clip = (files) => ({ files, types: ['Files'], getData: () => '' });
  function Two({ onA, onB }) {
    const [a, setA] = useState([]); const [b, setB] = useState([]);
    return (<>
      <div data-image-scope="pa"><textarea aria-label="סעיף א" /><QuestionImagesEditor compact scope="pa" addLabel="הוספת תמונה לסעיף א" items={a} onChange={(l) => { setA(l); onA(l); }} /></div>
      <div data-image-scope="pb"><textarea aria-label="סעיף ב" /><QuestionImagesEditor compact scope="pb" addLabel="הוספת תמונה לסעיף ב" items={b} onChange={(l) => { setB(l); onB(l); }} /></div>
      <textarea aria-label="גוף השאלה" />
    </>);
  }
  it('a pasted image goes only to the part where it was pasted', async () => {
    let a = [], b = []; render(<Two onA={(l) => { a = l; }} onB={(l) => { b = l; }} />);
    fireEvent.paste(screen.getByLabelText('סעיף ב'), { clipboardData: clip([file('p.png')]) });
    await waitFor(() => expect(b.length).toBe(1));
    expect(a.length).toBe(0);
    fireEvent.paste(screen.getByLabelText('גוף השאלה'), { clipboardData: clip([file('q.png')]) });
    await new Promise((r) => setTimeout(r, 20));
    expect(a.length + b.length).toBe(1);
  });
  it('shows a small add-image icon named for the part', () => {
    render(<Two onA={() => {}} onB={() => {}} />);
    expect(screen.getByRole('button', { name: 'הוספת תמונה לסעיף א' })).toBeInTheDocument();
  });
});

describe('QuestionImages (display)', () => {
  it('signs stored paths, uses the description as alt text, and opens a larger view', async () => {
    const show = vi.fn(); HTMLDialogElement.prototype.showModal = function () { this.open = true; show(); };
    render(<QuestionImages items={[{ path: 'a/b.png', alt_text: 'גרף הפונקציה', width: 400, height: 300 }]} />);
    const img = await screen.findByRole('img', { name: 'גרף הפונקציה' });
    expect(img).toHaveAttribute('src', 'https://img.test/a/b.png');
    expect(img).toHaveAttribute('width', '400');
    fireEvent.click(screen.getByRole('button', { name: 'הגדלה: גרף הפונקציה' }));
    expect(show).toHaveBeenCalled();
  });
  it('a missing description still gives a readable label', async () => {
    render(<QuestionImages items={[{ url: 'blob:x', alt_text: '' }, { url: 'blob:y', alt_text: ' ' }]} />);
    expect(screen.getByRole('img', { name: 'תמונה 1 מתוך 2' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: '2 תמונות בשאלה' })).toBeInTheDocument();
  });
  it('renders nothing without images', () => {
    const { container } = render(<QuestionImages items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

const mount = (path) => render(<MemoryRouter initialEntries={[path]}><Routes>
  <Route path="/teacher/questions/new" element={<QuestionEditorPage key="new" />} />
  <Route path="/teacher/questions/:questionId" element={<QuestionEditorPage />} />
  <Route path="/teacher/questions" element={<p>בנק</p>} /></Routes></MemoryRouter>);

describe('QuestionEditorPage hints', () => {
  it('shows a saved third hint and sends all three back on save', async () => {
    const qa = await import('../questionsApi');
    const base = (await qa.fetchQuestion('q1')).data;
    qa.fetchQuestion.mockResolvedValueOnce({ data: { ...base, question_hints: [
      { level: 1, content_md: 'ר1' }, { level: 2, content_md: 'ר2' }, { level: 3, content_md: 'ר3' }] }, error: null });
    qa.saveQuestion.mockClear();
    mount('/teacher/questions/q1');
    await screen.findByDisplayValue('שאלה');
    expect(screen.getByText('רמז שלישי')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('כותרת'), { target: { value: 'שאלה 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שאלה' }));
    await screen.findByText('בנק');
    expect(qa.saveQuestion.mock.calls[0][0].hints).toEqual([
      { level: 1, content_md: 'ר1' }, { level: 2, content_md: 'ר2' }, { level: 3, content_md: 'ר3' }]);
  });
});

describe('QuestionEditorPage with images', () => {
  it('hides the images block until the database supports it', async () => {
    st.probe = false; mount('/teacher/questions/q1');
    await screen.findByDisplayValue('שאלה');
    expect(screen.queryByRole('button', { name: 'הוספת תמונה' })).toBeNull();
  });

  it('a new image makes the form dirty and is saved with the question', async () => {
    mount('/teacher/questions/q1');
    await screen.findByRole('button', { name: 'הוספת תמונה' });
    const save = screen.getByRole('button', { name: 'שמירת שאלה' });
    expect(save).toBeDisabled();
    pickFiles([file('a.png')]);
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.change(screen.getByLabelText('תיאור תמונה 1'), { target: { value: 'שרטוט' } });
    fireEvent.click(save);
    await screen.findByText('בנק');
    expect(st.calls).toHaveLength(1);
    const [qid, items] = st.calls[0];
    expect(qid).toBe('q1');
    expect(items).toEqual([expect.objectContaining({ alt_text: 'שרטוט', type: 'image/png' })]);
  });

  it('a new question gets its images after it has an id', async () => {
    st.save = 'fresh-id'; mount('/teacher/questions/new');
    await screen.findByRole('button', { name: 'הוספת תמונה' });
    fireEvent.change(screen.getByLabelText('כותרת'), { target: { value: 'חדשה' } });
    pickFiles([file('a.png')]);
    await screen.findByLabelText('תיאור תמונה 1');
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שאלה' }));
    await screen.findByText('בנק');
    expect(st.calls[0][0]).toBe('fresh-id');
  });

  it('when some images fail, the page stays and says so', async () => {
    st.apply = { failed: 1 }; mount('/teacher/questions/q1');
    await screen.findByRole('button', { name: 'הוספת תמונה' });
    pickFiles([file('a.png')]);
    await screen.findByLabelText('תיאור תמונה 1');
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שאלה' }));
    await screen.findByText('השאלה נשמרה, אבל חלק מהתמונות לא נשמרו. אפשר לנסות שוב.');
    expect(screen.queryByText('בנק')).toBeNull();
  });

  it('no image change → images are not touched on save', async () => {
    st.images = [{ id: 'i1', path: 'p/1.png', alt_text: 'א', position: 0 }];
    mount('/teacher/questions/q1');
    await screen.findByLabelText('תיאור תמונה 1');
    fireEvent.change(screen.getByDisplayValue('שאלה'), { target: { value: 'שאלה 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שאלה' }));
    await screen.findByText('בנק');
    expect(st.calls).toHaveLength(0);
  });
});

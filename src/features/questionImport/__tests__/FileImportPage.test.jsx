import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import tree from './fixtures/topics-tree.json';
import javaA from './fixtures/java-bank-write-expr.json';

const st = vi.hoisted(() => ({ ready: true, calls: [], items: new Map() }));
const cs = tree.subjects[0];
const flat = []; const rec = (ns, p) => ns.forEach((n, i) => { flat.push({ id: n.id, course_id: cs.id, parent_id: p, title: n.title, position: i, is_archived: false }); rec(n.children ?? [], n.id); });
rec(cs.topics, null);

vi.mock('../importApi', () => ({
  probeImportTables: vi.fn(async () => ({ data: st.ready, error: null })),
  fetchCoursesWithTopics: vi.fn(async () => ({ data: [{ id: cs.id, title: cs.title, programming_language: 'java', is_archived: false, topics: flat }], error: null })),
  fetchBankQuestions: vi.fn(async () => ({ data: [{ id: 'b1', title: 'קיימת', course_id: cs.id, body_md: javaA.questions[0].body_md, question_parts: (javaA.questions[0].parts ?? []).map((p, i) => ({ body_md: p.body_md, position: i })) }], error: null })),
  fetchImportedFiles: vi.fn(async () => ({ data: [], error: null })),
  fetchBatches: vi.fn(async () => ({ data: [], error: null })),
  startBatch: vi.fn(async (id) => { st.calls.push(['start', id]); return { data: { ok: true, status: 'importing' }, error: null }; }),
  importItem: vi.fn(async (b, sha, ref, q) => {
    st.calls.push(['item', ref, q.status, q.course_id]);
    const k = `${sha}:${ref}`; const existing = st.items.has(k); if (!existing) st.items.set(k, `id-${ref}`);
    return { data: { ok: true, question_id: st.items.get(k), existing, part_ids: [], images: 0, part_images: [] }, error: null };
  }),
  finishBatch: vi.fn(async () => ({ data: { ok: true }, error: null })),
  undoBatch: vi.fn(), restoreBatch: vi.fn(),
  currentUserId: vi.fn(async () => 'teacher-1'),
}));
import FileImportPage from '../FileImportPage';

HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

let errSpy;
beforeEach(() => { st.calls = []; st.items = new Map(); st.ready = true; errSpy = vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { const bad = errSpy.mock.calls.map((c) => String(c[0])).filter((m) => !/not wrapped in act|scrollTo|Not implemented/.test(m)); cleanup(); errSpy.mockRestore(); expect(bad).toEqual([]); });

const mount = () => render(<MemoryRouter><FileImportPage /></MemoryRouter>);
const jsonFile = (data, name) => new File([JSON.stringify(data)], name, { type: 'application/json' });
async function drop(files) {
  await waitFor(() => expect(screen.getByText('גררו לכאן קבצים או לחצו לבחירה')).toBeTruthy());
  const input = document.querySelector('input[type=file]');
  fireEvent.change(input, { target: { files } });
  await waitFor(() => expect(screen.getByText(files[files.length - 1].name)).toBeTruthy());
}
const settled = (fn) => waitFor(fn, { timeout: 3000 });

describe('question file import page', () => {
  it('checks a real converted file, marks the bank duplicate and imports the rest as drafts', async () => {
    mount();
    await drop([jsonFile(javaA, 'java-bank-write-expr.json')]);
    // one question equals a bank question → not selected by default
    await settled(() => expect(screen.getByText('כבר במאגר')).toBeTruthy());
    await settled(() => expect(screen.getAllByText('41 ייכנסו').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: 'ייבוא 41 שאלות כטיוטות' }));
    const dialog = await waitFor(() => { const d = [...document.querySelectorAll('dialog')].find((x) => x.open); expect(d).toBeTruthy(); return d; });
    fireEvent.click(within(dialog).getByRole('button', { name: 'ייבוא', hidden: true }));
    await waitFor(() => expect(screen.getByText('41 שאלות נכנסו למאגר כטיוטות.')).toBeTruthy());
    const items = st.calls.filter((c) => c[0] === 'item');
    expect(items).toHaveLength(41);
    expect(items.every((c) => c[2] === 'draft' && c[3] === cs.id)).toBe(true);
    expect(st.calls.filter((c) => c[0] === 'start')).toHaveLength(1);
  });

  it('refuses a file that is not hevanti-questions v1 and offers no import', async () => {
    mount();
    await drop([jsonFile({ schemaVersion: 1, questions: [] }, 'other.json')]);
    await settled(() => expect(screen.getByText(/זה לא קובץ שאלות בפורמט hevanti-questions/)).toBeTruthy());
    expect(screen.getByRole('button', { name: /ייבוא 0 שאלות/ }).disabled).toBe(true);
  });

  it('marks a second copy of the same file and repeated questions', async () => {
    mount();
    await drop([jsonFile(javaA, 'a.json'), jsonFile(javaA, 'b.json')]);
    await settled(() => expect(screen.getByText(/אותו קובץ כמו a.json/)).toBeTruthy());
    await settled(() => expect(screen.getAllByText('כפולה').length).toBe(41));
  });

  it('checks and previews but does not import while the database is not updated', async () => {
    st.ready = false;
    mount();
    await drop([jsonFile(javaA, 'a.json')]);
    expect(screen.getByText(/הייבוא עצמו ייפתח אחרי עדכון מסד הנתונים/)).toBeTruthy();
    await settled(() => expect(screen.getByRole('button', { name: 'ייבוא 41 שאלות כטיוטות' }).disabled).toBe(true));
  });

  it('opens the preview and lets the teacher exclude a question', async () => {
    mount();
    await drop([jsonFile(javaA, 'a.json')]);
    await settled(() => expect(screen.getAllByText('41 ייכנסו').length).toBeGreaterThan(0));
    const box = screen.getByRole('checkbox', { name: `לייבא את: ${javaA.questions[1].title}` });
    fireEvent.click(box);
    expect(screen.getAllByText('40 ייכנסו').length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'תצוגה מקדימה' })[1]);
    expect(screen.getAllByText('פתרון').length).toBeGreaterThan(0);
  });
});

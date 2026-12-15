import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QuestionPicker from '../QuestionPicker';
import { summarize } from '../pickerSummary';
import * as qapi from '../../questions/questionsApi';

vi.mock('../../questions/questionsApi', () => ({ PICKER_PAGE: 20, fetchPickerPage: vi.fn(), partCountOf: (q) => q?.question_parts?.[0]?.count ?? 0 }));
vi.mock('../../content/contentApi', () => ({
  fetchTopics: () => Promise.resolve({ error: null, data: [
    { id: 'u1', parent_id: null, title: 'הסתברות', position: 1, is_archived: false },
    { id: 't1', parent_id: 'u1', title: 'עץ', position: 1, is_archived: false },
    { id: 'u2', parent_id: null, title: 'סדרות', position: 2, is_archived: false },
  ] }),
}));
vi.mock('../../../components/markdown/Markdown', () => ({ default: ({ children }) => <div>{children}</div> }));

const Q = (n, extra = {}) => ({ id: `q${n}`, title: `שאלה ${n}`, body_md: `גוף ${n}`, difficulty: 'basic', status: 'ready', question_topics: [{ topic_id: 't1' }], ...extra });
const page = (rows, count = rows.length) => Promise.resolve({ data: rows, error: null, count });
beforeEach(() => { qapi.fetchPickerPage.mockReset(); qapi.fetchPickerPage.mockImplementation(() => page([Q(1), Q(2), Q(3)])); });
const setup = (props = {}) => {
  const onAdd = vi.fn(() => Promise.resolve({ error: null })); const onClose = vi.fn();
  render(<QuestionPicker courseId="c1" usedIds={[]} nextPos={4} onAdd={onAdd} onClose={onClose} {...props} />);
  return { onAdd, onClose };
};
const box = (n) => screen.getByRole('checkbox', { name: `בחירת השאלה: שאלה ${n}` });

describe('QuestionPicker', () => {
  it('shows how many parts a multi-part question has', async () => {
    qapi.fetchPickerPage.mockImplementation(() => page([Q(1, { question_parts: [{ count: 3 }] }), Q(2, { question_parts: [{ count: 0 }] })]));
    setup(); await screen.findByText('גוף 1');
    expect(screen.getAllByText('3 סעיפים').length).toBe(1);
  });
  it('shows the question body and the total', async () => {
    setup(); expect(await screen.findByText('גוף 1')).toBeTruthy(); expect(screen.getByText('מוצגות 3 מתוך 3')).toBeTruthy();
  });
  it('keeps the selection when filters change, and expanding a card does not change it', async () => {
    setup(); await screen.findByText('גוף 1');
    await userEvent.click(box(2));
    await userEvent.click(screen.getAllByRole('button', { name: 'הצג יותר' })[1]);
    expect(box(2).checked).toBe(true);
    qapi.fetchPickerPage.mockImplementation(() => page([Q(9, { difficulty: 'advanced' })]));
    await userEvent.click(screen.getByRole('button', { name: 'מתקדם' }));
    await screen.findByText('גוף 9');
    expect(qapi.fetchPickerPage.mock.calls.at(-1)[0].difficulty).toBe('advanced');
    expect(screen.getAllByText('נבחרה שאלה אחת').length).toBeGreaterThan(0);
  });
  it('a unit opens its sub-topics; the topic filter reaches the server', async () => {
    setup(); await screen.findByText('גוף 1');
    await userEvent.click(screen.getByRole('button', { name: 'הסתברות' }));
    await userEvent.click(await screen.findByRole('button', { name: 'עץ' }));
    await waitFor(() => expect(qapi.fetchPickerPage.mock.calls.at(-1)[0].topicIds).toEqual(['t1']));
  });
  it('loads more pages from the right offset', async () => {
    qapi.fetchPickerPage.mockImplementation((_f, from) => page(from === 0 ? [Q(1), Q(2)] : [Q(3)], 3));
    setup(); await screen.findByText('גוף 1');
    await userEvent.click(screen.getByRole('button', { name: /טעינת עוד שאלות/ }));
    await screen.findByText('גוף 3');
    expect(qapi.fetchPickerPage.mock.calls.at(-1)[1]).toBe(2);
  });
  it('adds the selection in the teacher order, after the existing questions', async () => {
    const { onAdd, onClose } = setup(); await screen.findByText('גוף 1');
    await userEvent.click(box(1)); await userEvent.click(box(3));
    const review = screen.getAllByRole('list', { name: 'סקירה' })[0];
    expect(within(review).queryByRole('button', { name: /הזזה למעלה|הזזה למטה/ })).toBeNull();
    fireEvent.keyDown(within(review).getByRole('button', { name: 'גרירה לשינוי הסדר: שאלה 3' }), { key: 'ArrowUp' });
    expect(within(review).getByRole('button', { name: 'הסרה מהבחירה: שאלה 1' })).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: 'הוספת 2 שאלות לטיוטה' })[0]);
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
    expect(onAdd.mock.calls).toEqual([['q3', 4], ['q1', 5]]);
  });
  it('on a partial failure only the failed questions stay selected', async () => {
    const onAdd = vi.fn((id) => Promise.resolve({ error: id === 'q2' ? new Error('x') : null }));
    const { onClose } = setup({ onAdd }); await screen.findByText('גוף 1');
    await userEvent.click(box(1)); await userEvent.click(box(2));
    await userEvent.click(screen.getAllByRole('button', { name: 'הוספת 2 שאלות לטיוטה' })[0]);
    expect((await screen.findAllByText('נוספו 1 שאלות. 1 לא נוספו ונשארו בבחירה.')).length).toBeGreaterThan(0);
    expect(onClose).not.toHaveBeenCalled(); expect(box(2).checked).toBe(true); expect(box(1).checked).toBe(false);
  });
  it('sorts easiest first by default; the sort button switches to last updated', async () => {
    setup(); await screen.findByText('גוף 1');
    expect(qapi.fetchPickerPage.mock.calls[0][0].sort).toBe('difficulty');
    await userEvent.click(screen.getByRole('button', { name: 'מיון: מהקל לקשה' }));
    await waitFor(() => expect(qapi.fetchPickerPage.mock.calls.at(-1)[0].sort).toBe('recent'));
    expect(screen.getByRole('button', { name: 'מיון: עודכנו לאחרונה' })).toBeTruthy();
  });
  it('topic, sub-topic and difficulty are separate labelled groups; each unit has its own colour', async () => {
    setup(); await screen.findByText('גוף 1');
    expect(screen.getByRole('group', { name: 'נושאים' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'רמת קושי' })).toBeTruthy();
    const a = screen.getByRole('button', { name: 'הסתברות' }); const b = screen.getByRole('button', { name: 'סדרות' });
    expect(a.style.getPropertyValue('--h')).not.toBe(b.style.getPropertyValue('--h'));
    await userEvent.click(a);
    expect(await screen.findByRole('group', { name: 'תתי־נושאים: הסתברות' })).toBeTruthy();
    // the card shows its topic, in its unit's colour, and its level with stars
    expect(screen.getAllByText('עץ').length).toBeGreaterThan(1);
  });
  it('already used questions are excluded on the server', async () => {
    setup({ usedIds: ['q7'] }); await screen.findByText('גוף 1');
    expect(qapi.fetchPickerPage.mock.calls[0][0].excludeIds).toEqual(['q7']);
  });
});

describe('summarize', () => {
  const topics = new Map([['u', { id: 'u', parent_id: null }], ['a', { id: 'a', parent_id: 'u' }], ['b', { id: 'b', parent_id: 'a' }]]);
  it('groups by difficulty and by level-2 topic; no topic stays countable', () => {
    const s = summarize([{ difficulty: 'basic', topicIds: ['b'] }, { difficulty: 'basic', topicIds: ['a'] }, { difficulty: 'advanced', topicIds: [] }], topics);
    expect(s.total).toBe(3);
    expect(s.byDifficulty.find((x) => x.key === 'basic').count).toBe(2);
    expect(s.byTopic.find((x) => x.key === 'a').count).toBe(2);
    expect(s.byTopic.find((x) => x.key === null).count).toBe(1);
  });
});

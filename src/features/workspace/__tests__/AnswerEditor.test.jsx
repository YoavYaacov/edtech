import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AnswerEditor } from '../WorkspacePage';

vi.mock('../workspaceApi', async (orig) => ({ ...(await orig()), saveAnswer: vi.fn(async () => ({ data: null, error: null })) }));

const base = { id: 'q1', question_type: 'text', body_md: 'x', title: 't', starter_code: '' };
const render1 = (aq, course) => render(
  <MemoryRouter><AnswerEditor aq={aq} course={course} answer={undefined} closed={false} review={undefined}
    onChange={() => {}} onSaved={() => {}} registerFlush={() => {}} /></MemoryRouter>);

// Regression: the editor must render (it once referenced an out-of-scope variable and crashed the whole page).
describe('AnswerEditor renders for every editor configuration', () => {
  it('text in a maths course → full editor', () => { render1(base, { code: 'MATH-9' }); expect(screen.getByRole('heading', { level: 3 })).toBeTruthy(); });
  it('text in another course → compact editor', () => { render1(base, { title: 'היסטוריה' }); expect(screen.getByRole('heading', { level: 3 })).toBeTruthy(); });
  it('code question → code editor', () => { render1({ ...base, question_type: 'code', programming_language: 'java' }, { programming_language: 'java' }); expect(screen.getByRole('heading', { level: 3 })).toBeTruthy(); });
  it('works with no course loaded', () => { render1(base, undefined); expect(screen.getByRole('heading', { level: 3 })).toBeTruthy(); });
});

// M20: the Java run button appears only when the teacher allowed running, and only for a Java code question.
describe('AnswerEditor run button', () => {
  const renderRun = (aq, allowRun) => render(
    <MemoryRouter><AnswerEditor aq={aq} course={{ programming_language: 'java' }} answer={undefined} closed={false} review={undefined}
      onChange={() => {}} onSaved={() => {}} registerFlush={() => {}} allowRun={allowRun} /></MemoryRouter>);
  const code = { ...base, question_type: 'code', programming_language: 'java', starter_code: 'public class Main {}' };
  it('shows Run for a Java code question when allowed', async () => {
    renderRun(code, true);
    expect(await screen.findByTestId('run-code')).toBeTruthy();
  });
  it('hides Run when the teacher did not allow it', async () => {
    renderRun(code, false);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('run-code')).toBeNull();
  });
  it('hides Run for C# and for text questions', async () => {
    renderRun({ ...code, programming_language: 'csharp' }, true);
    renderRun(base, true);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('run-code')).toBeNull();
  });
});

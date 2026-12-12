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

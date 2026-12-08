import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import AnswerView from '../AnswerView';

describe('AnswerView', () => {
  it('renders markdown, not the raw source', () => {
    render(<AnswerView value={'**חשוב** ו־`x`'} />);
    const box = screen.getByRole('group', { name: 'התשובה שלך' });
    expect(box.querySelector('strong')?.textContent).toBe('חשוב');
    expect(box.textContent).not.toContain('**');
  });
  it('shows a quiet message when empty', () => {
    render(<AnswerView value="  " />);
    expect(screen.getByText('לא נכתבה תשובה')).toBeTruthy();
  });
});

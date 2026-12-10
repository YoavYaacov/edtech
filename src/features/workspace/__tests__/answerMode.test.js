import { describe, expect, it } from 'vitest';
import { isMathQuestion } from '../answerMode';

describe('isMathQuestion', () => {
  it('inline and display formulas in a text question', () => {
    expect(isMathQuestion({ question_type: 'text', body_md: 'פתרו $x^2=4$' })).toBe(true);
    expect(isMathQuestion({ question_type: 'text', body_md: 'א\n$$\\frac{1}{2}$$\nב' })).toBe(true);
  });
  it('plain text, prices and code questions are not math', () => {
    expect(isMathQuestion({ question_type: 'text', body_md: 'הסבירו במילים' })).toBe(false);
    expect(isMathQuestion({ question_type: 'text', body_md: 'עלה $5' })).toBe(false);
    expect(isMathQuestion({ question_type: 'code', body_md: '$x$' })).toBe(false);
    expect(isMathQuestion(null)).toBe(false);
  });
});

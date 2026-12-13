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

import { answerEditorFor, courseDomain } from '../answerMode';
describe('answerEditorFor (approved order)', () => {
  const math = { title: 'מתמטיקה 5 יח״ל', code: '', programming_language: null };
  const cs = { title: 'מדעי המחשב', code: 'CS', programming_language: 'java' };
  const hist = { title: 'היסטוריה', code: '', programming_language: null };
  it('code question is always the code editor, even in a maths course', () => {
    expect(answerEditorFor({ question_type: 'code', body_md: '$x$' }, math)).toBe('code');
  });
  it('text question in a maths course gets the full editor with no formula in the body', () => {
    expect(answerEditorFor({ question_type: 'text', body_md: 'חשבו את שטח המשולש' }, math)).toBe('math');
  });
  it('text question with a formula gets the full editor in any course', () => {
    expect(answerEditorFor({ question_type: 'text', body_md: 'פתרו $x=2$' }, hist)).toBe('math');
  });
  it('other text questions get the compact editor; programming courses are never maths by name', () => {
    expect(answerEditorFor({ question_type: 'text', body_md: 'הסבירו' }, hist)).toBe('compact');
    expect(answerEditorFor({ question_type: 'text', body_md: 'הסבירו' }, { ...cs, title: 'מתמטיקה בדידה' })).toBe('compact');
    expect(courseDomain({ title: 'פיזיקה', code: 'PHY', programming_language: null })).toBe('math');
    expect(answerEditorFor({ question_type: 'text', body_md: 'x' }, null)).toBe('compact');
  });
});

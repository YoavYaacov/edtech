import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import DifficultyTag from '../DifficultyTag';

describe('DifficultyTag', () => {
  it('basic … advanced keep their stars', () => {
    const { container } = render(<DifficultyTag value="advanced" />);
    expect(screen.getByText('מתקדם')).toBeTruthy();
    expect(container.textContent).toContain('★★★');
    expect(container.querySelector('svg')).toBeNull();
  });
  it('"רמת בגרות" shows an outlined academic cap, no stars', () => {
    const { container } = render(<DifficultyTag value="bagrut" />);
    expect(screen.getByText('רמת בגרות')).toBeTruthy();
    expect(container.textContent).not.toContain('★');
    expect(container.querySelector('svg[data-cap="outline"]')).not.toBeNull();
  });
  it('"בגרות" shows a filled academic cap, told apart by shape', () => {
    const { container } = render(<DifficultyTag value="bagrut_exam" />);
    expect(screen.getByText('בגרות')).toBeTruthy();
    expect(container.querySelector('svg[data-cap="filled"]')).not.toBeNull();
    expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });
  it('an unknown value shows a dash and no mark', () => {
    const { container } = render(<DifficultyTag value="nope" />);
    expect(container.textContent).toContain('—');
    expect(container.querySelector('svg')).toBeNull();
  });
});

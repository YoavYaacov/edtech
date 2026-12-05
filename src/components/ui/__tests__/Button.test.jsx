import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Button from '../Button';

describe('Button loading', () => {
  it('shows a visible spinner, is disabled and announces busy', () => {
    const { container } = render(<Button loading>שמירה</Button>);
    const b = screen.getByRole('button', { name: 'שמירה' });
    expect(b.disabled).toBe(true);
    expect(b.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelector('[class*="spinner"]')).toBeTruthy();
  });
  it('idle: no spinner, not busy', () => {
    const { container } = render(<Button>שמירה</Button>);
    expect(container.querySelector('[class*="spinner"]')).toBeNull();
    expect(screen.getByRole('button').getAttribute('aria-busy')).toBeNull();
  });
});

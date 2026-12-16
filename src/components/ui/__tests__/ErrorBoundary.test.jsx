import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ErrorBoundary from '../ErrorBoundary';

function Boom({ on }) {
  if (on) throw new Error('boom');
  return <p>בסדר</p>;
}

describe('ErrorBoundary', () => {
  it('shows a message instead of a blank screen, and draws again after the cause is gone', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(<ErrorBoundary resetKey="a"><Boom on /></ErrorBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('משהו השתבש בתצוגה של המסך הזה.');
    expect(screen.getByRole('button', { name: 'רענון הדף' })).toBeInTheDocument();
    rerender(<ErrorBoundary resetKey="b"><Boom on={false} /></ErrorBoundary>);
    expect(screen.getByText('בסדר')).toBeInTheDocument();
    spy.mockRestore();
  });

  it('uses a local fallback when given one', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ErrorBoundary fallback={() => <span>תקלה מקומית</span>}><Boom on /></ErrorBoundary>);
    expect(screen.getByText('תקלה מקומית')).toBeInTheDocument();
    spy.mockRestore();
  });
});

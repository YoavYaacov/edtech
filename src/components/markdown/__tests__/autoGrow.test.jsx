import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import MarkdownField from '../MarkdownField';

function Harness(props) {
  const [v, setV] = useState('');
  return <MarkdownField variant="compact" aria-label="f" value={v} onChange={(e) => setV(e.target.value)} {...props} />;
}

describe('MarkdownField autoGrow', () => {
  it('sets an explicit height (at least rows) and keeps typing working', () => {
    render(<Harness autoGrow rows={3} />);
    const ta = screen.getByLabelText('f');
    expect(ta.style.height).not.toBe('');
    fireEvent.change(ta, { target: { value: 'a\nb\nc\nd' } });
    expect(ta.value).toBe('a\nb\nc\nd');
    expect(parseFloat(ta.style.height)).toBeGreaterThan(0);
  });
  it('does not touch height without autoGrow', () => {
    render(<Harness rows={3} />);
    expect(screen.getByLabelText('f').style.height).toBe('');
  });
});

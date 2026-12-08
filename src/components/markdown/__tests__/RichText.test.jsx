import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import RichText, { RICH_CONTENT_SINCE } from '../RichText';

describe('RichText (legacy content stays as written)', () => {
  it('old text is not re-interpreted: asterisks, tildes and newlines stay literal', () => {
    const { container } = render(<RichText stamp="2026-11-01T10:00:00Z">{'a *b* ~~c~~\nשורה 2'}</RichText>);
    expect(container.querySelector('em, del, p')).toBeNull();
    expect(container.textContent).toBe('a *b* ~~c~~\nשורה 2');
  });
  it('text written after the cutoff renders as rich text', () => {
    const { container } = render(<RichText stamp={RICH_CONTENT_SINCE}>{'a *b* ~~c~~'}</RichText>);
    expect(container.querySelector('em').textContent).toBe('b');
    expect(container.querySelector('del').textContent).toBe('c');
  });
  it('missing timestamp is treated as legacy', () => {
    const { container } = render(<RichText>{'*x*'}</RichText>);
    expect(container.querySelector('em')).toBeNull();
  });
});

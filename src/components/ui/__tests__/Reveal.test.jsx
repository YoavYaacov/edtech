import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import Reveal from '../Reveal';

afterEach(() => { delete Element.prototype.animate; });

function fakeAnimate() {
  const made = [];
  Element.prototype.animate = vi.fn(function animate() { const a = { cancel: vi.fn(), onfinish: null, oncancel: null }; made.push(a); return a; });
  return made;
}

describe('Reveal', () => {
  it('opens at once and grows in; closing keeps the content until it has folded', () => {
    const made = fakeAnimate();
    const ui = (open) => <Reveal open={open}><ul><li>שיעורון</li></ul></Reveal>;
    const { rerender } = render(ui(false));
    expect(screen.queryByText('שיעורון')).toBeNull();
    rerender(ui(true));
    expect(screen.getByText('שיעורון')).toBeTruthy();
    expect(made.length).toBeGreaterThan(1); // the area and its item
    rerender(ui(false));
    expect(screen.getByText('שיעורון')).toBeTruthy(); // still there while folding
    expect(screen.getByText('שיעורון').closest('[inert]')).toBeTruthy(); // but not reachable
    const fold = made.filter((a) => a.onfinish).at(-1);
    act(() => fold.onfinish());
    expect(screen.queryByText('שיעורון')).toBeNull();
  });

  it('without animations it just shows and hides', () => {
    const { rerender } = render(<Reveal open><p>תוכן</p></Reveal>);
    rerender(<Reveal open={false}><p>תוכן</p></Reveal>);
    expect(screen.queryByText('תוכן')).toBeNull();
  });
});

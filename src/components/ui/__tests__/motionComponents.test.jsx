import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Trash2 } from 'lucide-react';
import SegmentedControl from '../SegmentedControl';
import ActionMenu from '../ActionMenu';
import Badge from '../Badge';

afterEach(() => vi.restoreAllMocks());
const opts = [{ value: 'a', label: 'א' }, { value: 'b', label: 'ב' }];

describe('SegmentedControl indicator', () => {
  it('without layout (nothing measurable) the active option paints itself: no thumb, no broken state', () => {
    const { container } = render(<SegmentedControl label="x" value="a" options={opts} onChange={() => {}} />);
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(screen.getByRole('radio', { name: 'א' }).getAttribute('aria-checked')).toBe('true');
  });
  it('when laid out, a thumb sits under the active option and slides on change', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(50);
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function () { return this.textContent === 'ב' ? 52 : 2; });
    const { container, rerender } = render(<SegmentedControl label="x" value="a" options={opts} onChange={() => {}} />);
    const thumb = () => container.querySelector('span[aria-hidden="true"]');
    expect(thumb().style.transform).toBe('translateX(2px)');
    expect(thumb().className).not.toMatch(/slide/); // placed, not animated, on first paint
    rerender(<SegmentedControl label="x" value="b" options={opts} onChange={() => {}} />);
    expect(thumb().style.transform).toBe('translateX(52px)');
    expect(thumb().className).toMatch(/slide/);
  });
});

describe('ActionMenu closing', () => {
  it('after a choice the menu is gone for assistive tech at once, then unmounts after its fade', async () => {
    const onSelect = vi.fn();
    render(<ActionMenu label="עוד" items={[{ label: 'מחיקה', icon: Trash2, onSelect }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'עוד' }));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'מחיקה' }));
    expect(onSelect).toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull(); // aria-hidden while fading
    await waitFor(() => expect(document.querySelector('ul[role="menu"]')).toBeNull());
  });
});

describe('Badge change pulse', () => {
  it('does not pulse on first paint, pulses once when the text changes', () => {
    const { container, rerender } = render(<Badge>טיוטה</Badge>);
    expect(container.firstChild.className).not.toMatch(/motion-change/);
    rerender(<Badge>פורסם</Badge>);
    expect(container.firstChild.className).toMatch(/motion-change/);
  });
});

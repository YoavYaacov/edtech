import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { useFitVisibleScreen } from '../useFitVisibleScreen';

function Box({ query = 'phone' }) {
  const ref = useRef(null);
  useFitVisibleScreen(ref, query);
  return <div ref={ref} data-testid="box" />;
}

let vv; let matches;
beforeEach(() => {
  const listeners = {};
  vv = {
    height: 800, offsetTop: 0,
    addEventListener: (t, f) => { listeners[t] = f; }, removeEventListener: vi.fn(),
    fire: (t) => listeners[t]?.(),
  };
  matches = true;
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  window.matchMedia = vi.fn(() => ({ get matches() { return matches; }, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => { f(); return 1; });
});
afterEach(() => { vi.restoreAllMocks(); delete window.visualViewport; });

describe('useFitVisibleScreen', () => {
  it('on a phone the chat takes the visible height, and with the keyboard up it gets shorter instead of sliding up', () => {
    const { getByTestId } = render(<Box />);
    const box = getByTestId('box');
    expect(box.style.getPropertyValue('--vv-h')).toBe('800px');
    expect(box.dataset.keyboard).toBeUndefined();
    vv.height = 460; vv.offsetTop = 140; // keyboard opened, and the browser panned
    act(() => vv.fire('resize'));
    expect(box.style.getPropertyValue('--vv-h')).toBe('460px');
    expect(box.style.getPropertyValue('--vv-top')).toBe('140px');
    expect(box.dataset.keyboard).toBe('');
    vv.height = 800; vv.offsetTop = 0; // keyboard closed
    act(() => vv.fire('resize'));
    expect(box.style.getPropertyValue('--vv-h')).toBe('800px');
    expect(box.dataset.keyboard).toBeUndefined();
  });

  it('on a computer it sets nothing', () => {
    matches = false;
    const { getByTestId } = render(<Box />);
    expect(getByTestId('box').style.getPropertyValue('--vv-h')).toBe('');
  });
});

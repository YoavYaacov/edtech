import { afterEach, describe, expect, it, vi } from 'vitest';
import { getScrollRoot, getScrollY, onPageScroll, scrollToY } from '../scrollRoot';

afterEach(() => { document.body.innerHTML = ''; });

describe('scroll root', () => {
  it('uses the window when there is no shell scroll root', () => {
    expect(getScrollRoot()).toBe(null);
    const spy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    scrollToY(0);
    expect(spy).toHaveBeenCalledWith(0, 0);
    spy.mockRestore();
  });
  it('ignores the marked element while it does not scroll (mobile: the window scrolls)', () => {
    document.body.innerHTML = '<main data-scroll-root="" style="overflow-y: visible"></main>';
    expect(getScrollRoot()).toBe(null);
  });
  it('reads, sets and listens to the shell scroll root on desktop', () => {
    document.body.innerHTML = '<main data-scroll-root="" style="overflow-y: auto"><div class="other" style="overflow:auto"></div></main>';
    const main = document.querySelector('main');
    expect(getScrollRoot()).toBe(main);
    main.scrollTop = 0; main.scrollTo = undefined;
    scrollToY(300);
    expect(main.scrollTop).toBe(300);
    expect(getScrollY()).toBe(300);
    const fn = vi.fn(); const off = onPageScroll(fn);
    document.querySelector('.other').dispatchEvent(new Event('scroll'));
    expect(fn).not.toHaveBeenCalled();
    main.dispatchEvent(new Event('scroll'));
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    main.dispatchEvent(new Event('scroll'));
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

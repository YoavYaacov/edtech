import { afterEach, describe, expect, it } from 'vitest';
import { stageHeight } from '../LessonFrame';

// jsdom has no layout: positions and sizes are stubbed on the elements involved.
function rect(el, r) { el.getBoundingClientRect = () => ({ top: 0, height: 0, ...r }); }

describe('stageHeight (phone, the window scrolls, a bottom tab bar covers it)', () => {
  afterEach(() => { document.body.innerHTML = ''; });
  function setup() {
    document.body.innerHTML = '<div id="wrap"><iframe id="f"></iframe></div><nav data-tabbar></nav>';
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    const f = document.getElementById('f');
    rect(f, { top: 180 });
    rect(document.querySelector('[data-tabbar]'), { height: 70 });
    return f;
  }
  it('the viewer (fill) ends above the tab bar, so the arrows are on screen', () => {
    expect(stageHeight(setup(), true)).toBe(900 - 180 - 70 - 8);
  });
  it('a preview (no fill) also leaves the tab bar out', () => {
    expect(stageHeight(setup(), false)).toBe(900 - 70 - 120);
  });
});

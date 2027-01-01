import { describe, expect, it, vi } from 'vitest';
import { attachNativeInput, INPUT_COMMANDS, sinkInputMode, isTouchDevice } from '../nativeInput';

function fire(sink, inputType, extra = {}) {
  const ev = new InputEvent('beforeinput', { inputType, cancelable: true, bubbles: true, ...extra });
  sink.dispatchEvent(ev);
  return ev;
}

describe('phone keyboard input in the formula field', () => {
  it('maps delete / undo / redo beforeinput events to MathLive commands and cancels them', () => {
    const sink = document.createElement('span'); const mf = { executeCommand: vi.fn() };
    attachNativeInput(mf, sink);
    for (const [type, cmd] of Object.entries(INPUT_COMMANDS)) {
      const ev = fire(sink, type);
      expect(ev.defaultPrevented).toBe(true);
      expect(mf.executeCommand).toHaveBeenLastCalledWith(cmd);
    }
    expect(mf.executeCommand).toHaveBeenCalledTimes(Object.keys(INPUT_COMMANDS).length);
  });
  it('does not touch typing events or events during composition', () => {
    const sink = document.createElement('span'); const mf = { executeCommand: vi.fn() };
    attachNativeInput(mf, sink);
    expect(fire(sink, 'insertText', { data: 'x' }).defaultPrevented).toBe(false);
    expect(fire(sink, 'insertCompositionText', { data: 'ab' }).defaultPrevented).toBe(false);
    expect(fire(sink, 'deleteContentBackward', { isComposing: true }).defaultPrevented).toBe(false);
    expect(mf.executeCommand).not.toHaveBeenCalled();
  });
  it('detach stops handling; a missing sink is harmless', () => {
    const sink = document.createElement('span'); const mf = { executeCommand: vi.fn() };
    attachNativeInput(mf, sink)();
    fire(sink, 'deleteContentBackward');
    expect(mf.executeCommand).not.toHaveBeenCalled();
    expect(() => attachNativeInput(mf, null)()).not.toThrow();
  });
});

describe('sink keyboard variant', () => {
  it('defaults to the non-predictive keyboard, ?kb=text switches back', () => {
    expect(sinkInputMode('')).toBe('email');
    expect(sinkInputMode('?x=1')).toBe('email');
    expect(sinkInputMode('?kb=text')).toBe('text');
  });
});

describe('isTouchDevice', () => {
  it('computer: false (unchanged); touch: true', () => { expect(isTouchDevice('', false)).toBe(false); expect(isTouchDevice('', true)).toBe(true); });
  it('?kb=desktop forces the computer path on a phone', () => { expect(isTouchDevice('?kb=desktop', true)).toBe(false); });
  it('a touch screen with a mouse or touchpad too (touch laptop) takes the computer path', () => {
    expect(isTouchDevice('', true, true)).toBe(false);
    expect(isTouchDevice('', true, false)).toBe(true);
  });
});

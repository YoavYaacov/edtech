import { describe, expect, it, vi } from 'vitest';
import { attachNativeInput, diffComposition, INPUT_COMMANDS } from '../nativeInput';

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

describe('composition from predictive phone keyboards is typed as maths immediately', () => {
  function setup() {
    const host = document.createElement('div'); const root = host.attachShadow({ mode: 'open' });
    const sink = document.createElement('span'); root.append(sink);
    const calls = []; const mf = { executeCommand: (c) => calls.push(c) };
    const theirs = vi.fn(); sink.addEventListener('compositionupdate', theirs, true);
    attachNativeInput(mf, sink);
    const comp = (type, data) => sink.dispatchEvent(new CompositionEvent(type, { data, bubbles: true, composed: true }));
    return { sink, calls, theirs, comp };
  }
  it('diffComposition applies only the difference', () => {
    expect(diffComposition('', 'f')).toEqual({ deletes: 0, insert: 'f' });
    expect(diffComposition('ab', 'abc')).toEqual({ deletes: 0, insert: 'c' });
    expect(diffComposition('abc', 'ab')).toEqual({ deletes: 1, insert: '' });
    expect(diffComposition('abc', 'axy')).toEqual({ deletes: 2, insert: 'xy' });
  });
  it('types each update, deletes on shrink, and keeps MathLive\'s own composition handler out', () => {
    const { calls, theirs, comp, sink } = setup();
    comp('compositionstart', ''); comp('compositionupdate', 'f'); comp('compositionupdate', 'f(');
    comp('compositionupdate', 'f'); comp('compositionend', 'f');
    expect(calls).toEqual([
      ['typedText', 'f', { simulateKeystroke: true }], ['typedText', '(', { simulateKeystroke: true }], 'deleteBackward',
    ]);
    expect(theirs).not.toHaveBeenCalled();
    expect(sink.textContent).toBe('');
  });
  it('a different final text at commit is applied once', () => {
    const { calls, comp } = setup();
    comp('compositionstart', ''); comp('compositionupdate', 'teh'); comp('compositionend', 'the');
    expect(calls.filter((c) => c === 'deleteBackward').length).toBe(2);
    expect(calls.at(-1)).toEqual(['typedText', 'he', { simulateKeystroke: true }]);
  });
  it('swallows input events only while composing', () => {
    const { sink, comp } = setup(); const seen = vi.fn();
    sink.getRootNode().addEventListener('input', seen);
    sink.dispatchEvent(new Event('input', { bubbles: true, composed: true })); expect(seen).toHaveBeenCalledTimes(1);
    comp('compositionstart', ''); sink.dispatchEvent(new Event('input', { bubbles: true, composed: true })); expect(seen).toHaveBeenCalledTimes(1);
    comp('compositionend', ''); sink.dispatchEvent(new Event('input', { bubbles: true, composed: true })); expect(seen).toHaveBeenCalledTimes(2);
  });
});

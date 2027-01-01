import { describe, expect, it, vi } from 'vitest';
import { diffEdit, feedKey, passKey, PAD } from '../phoneInput';

describe('diffEdit', () => {
  it('typing appends', () => expect(diffEdit(PAD, `${PAD}4`)).toEqual({ removed: 0, added: '4' }));
  it('backspace removes one', () => expect(diffEdit(`${PAD}4x`, `${PAD}4`)).toEqual({ removed: 1, added: '' }));
  it('backspace over the filler is still a deletion', () => expect(diffEdit(PAD, PAD.slice(1))).toEqual({ removed: 1, added: '' }));
  it('a predicted word replacing the composing text is delete + type', () => expect(diffEdit(`${PAD}teh`, `${PAD}the`)).toEqual({ removed: 2, added: 'he' }));
  it('identical text is no edit', () => expect(diffEdit('abc', 'abc')).toEqual({ removed: 0, added: '' }));
  it('typing the same character twice is two characters, not one', () => expect(diffEdit(`${PAD}4`, `${PAD}44`)).toEqual({ removed: 0, added: '4' }));
});

describe('feedKey', () => {
  const mk = () => { const calls = []; const mf = new EventTarget(); mf.executeCommand = (c) => calls.push(c); return { mf, calls }; };
  it('a typed character becomes typedText with a simulated keystroke', () => {
    const { mf, calls } = mk(); feedKey(mf, '4');
    expect(calls).toEqual([['typedText', '4', { simulateKeystroke: true, focus: false, feedback: false }]]);
  });
  it('Backspace deletes backwards', () => { const { mf, calls } = mk(); feedKey(mf, 'Backspace'); expect(calls).toEqual(['deleteBackward']); });
  it('a key the field handlers take (preventDefault) is not applied twice', () => {
    const { mf, calls } = mk(); mf.addEventListener('keydown', (e) => e.preventDefault()); feedKey(mf, '\\');
    expect(calls).toEqual([]);
  });
  it('the key offered to the handlers carries key and code like a hardware keyboard', () => {
    const { mf } = mk(); const seen = vi.fn(); mf.addEventListener('keydown', (e) => seen(e.key, e.code)); feedKey(mf, 'x'); feedKey(mf, '\\');
    expect(seen.mock.calls).toEqual([['x', 'KeyX'], ['\\', 'Backslash']]);
  });
});

describe('passKey (a tablet with a hardware keyboard)', () => {
  const mk = () => { const calls = []; const mf = new EventTarget(); mf.executeCommand = (c) => calls.push(c); return { mf, calls }; };
  const key = (k, extra = {}) => new KeyboardEvent('keydown', { key: k, cancelable: true, ...extra });
  it('arrow keys move the caret inside the formula', () => {
    const { mf, calls } = mk();
    for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']) expect(passKey(mf, key(k))).toBe(true);
    expect(calls).toEqual(['moveToPreviousChar', 'moveToNextChar', 'moveUp', 'moveDown', 'moveToMathfieldStart', 'moveToMathfieldEnd']);
  });
  it('Shift + arrow extends the selection; Delete deletes forward', () => {
    const { mf, calls } = mk(); passKey(mf, key('ArrowLeft', { shiftKey: true })); passKey(mf, key('Delete'));
    expect(calls).toEqual(['extendSelectionBackward', 'deleteForward']);
  });
  it('Escape reaches the field handlers (the board box closes on it) and is not applied as text', () => {
    const { mf, calls } = mk(); const seen = vi.fn(); mf.addEventListener('keydown', (e) => seen(e.key));
    expect(passKey(mf, key('Escape'))).toBe(true); expect(seen).toHaveBeenCalledWith('Escape'); expect(calls).toEqual([]);
  });
  it('a handler that takes the key (the "\\" list and Up/Down) stops it', () => {
    const { mf, calls } = mk(); mf.addEventListener('keydown', (e) => e.preventDefault()); passKey(mf, key('ArrowDown')); expect(calls).toEqual([]);
  });
  it('letters, Enter, Backspace and shortcuts stay with the hidden field', () => {
    const { mf, calls } = mk();
    for (const e of [key('a'), key('Enter'), key('Backspace'), key('ArrowLeft', { ctrlKey: true })]) expect(passKey(mf, e)).toBe(false);
    expect(calls).toEqual([]);
  });
});

import { afterEach, beforeEach } from 'vitest';
import { attachPhoneInput, RESET_IDLE_MS } from '../phoneInput';

describe('attachPhoneInput (keyboard never rewritten under the IME)', () => {
  let el; let mf; let calls; let detach;
  const type = (text, extra = {}) => { el.value += text; el.dispatchEvent(Object.assign(new Event('input', { bubbles: true }), extra)); };
  const typed = () => calls.filter((c) => Array.isArray(c)).map((c) => c[1]).join('');
  beforeEach(() => {
    vi.useFakeTimers();
    el = document.createElement('textarea'); document.body.appendChild(el);
    mf = new EventTarget(); calls = []; mf.executeCommand = (c) => calls.push(c); mf.classList = { add() {}, remove() {} }; mf.getValue = () => '';
    detach = attachPhoneInput(mf, el);
  });
  afterEach(() => { detach(); el.remove(); vi.useRealTimers(); });

  it('the field text is not rewritten inside the input event (what made Android keyboards re-send characters)', () => {
    type('x');
    expect(el.value).toBe(`${PAD}x`);
    type('4');
    expect(el.value).toBe(`${PAD}x4`);
    expect(typed()).toBe('x4');
  });
  it('digits, minus and letters are each fed exactly once', () => {
    for (const ch of '2x-4=4x') type(ch);
    expect(typed()).toBe('2x-4=4x');
  });
  it('the same commit reported twice is not an edit', () => {
    type('4'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true }));
    expect(typed()).toBe('4');
  });
  it('composition: live updates are diffed, the end of the composition adds nothing', () => {
    el.dispatchEvent(new Event('compositionstart'));
    el.value = `${PAD}x`; el.dispatchEvent(new Event('input'));
    el.value = `${PAD}x4`; el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('compositionend'));
    expect(typed()).toBe('x4');
    vi.advanceTimersByTime(RESET_IDLE_MS + 10);
    expect(el.value).toBe(PAD); // refilled only after the keyboard went idle
  });
  it('a predicted word replacing the composing text is a delete plus the new letters', () => {
    el.dispatchEvent(new Event('compositionstart'));
    el.value = `${PAD}teh`; el.dispatchEvent(new Event('input'));
    el.value = `${PAD}the`; el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('compositionend'));
    expect(calls.filter((c) => c === 'deleteBackward').length).toBe(2);
    expect(typed()).toBe('teh' + 'he');
  });
  it('no refill while a word is being composed, even after a long pause', () => {
    el.dispatchEvent(new Event('compositionstart')); el.value = `${PAD}x`; el.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(5000);
    expect(el.value).toBe(`${PAD}x`);
  });
  it('Backspace after typing deletes one math character each', () => {
    type('x'); type('4');
    el.value = el.value.slice(0, -1); el.dispatchEvent(new Event('input'));
    expect(calls.filter((c) => c === 'deleteBackward').length).toBe(1);
  });
  it('a long Backspace hold never runs dry: the filler is refilled quickly when it is almost gone', () => {
    el.value = ''; el.dispatchEvent(new Event('input')); // everything deleted
    vi.advanceTimersByTime(60);
    expect(el.value).toBe(PAD);
  });
});

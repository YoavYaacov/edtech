import { describe, expect, it, vi } from 'vitest';
import { diffEdit, feedKey, PAD } from '../phoneInput';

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

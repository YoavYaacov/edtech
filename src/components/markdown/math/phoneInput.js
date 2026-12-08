// The phone's keyboard for the formula field.
//
// A plain hidden <textarea> takes the keyboard; MathLive's own keyboard sink is never used on a phone (its composition handling is
// what broke on Android). The textarea is only a SOURCE OF KEYSTROKES: after every input event the new text is diffed against
// the previous text, and the difference is replayed into MathLive as the same keystrokes a hardware keyboard would send
// (typed characters, Backspace). So the formula, its caret, the "\\" menu and every shortcut behave exactly like on a computer,
// whatever the phone keyboard does with composition, predictions or auto-correct (a replaced word is just "delete k, type m").
//
// The textarea always starts with a short run of invisible filler so Backspace always has something to delete (an empty field
// sends no event), and it is re-filled whenever no composition is in progress.
export const PAD = '​'.repeat(16);

// Minimal edit between two strings: how many characters were removed from the end of the common prefix and what replaced them.
export function diffEdit(prev, next) {
  let p = 0;
  const max = Math.min(prev.length, next.length);
  while (p < max && prev[p] === next[p]) p += 1;
  let s = 0;
  while (s < max - p && prev[prev.length - 1 - s] === next[next.length - 1 - s]) s += 1;
  return { removed: prev.length - p - s, added: next.slice(p, next.length - s) };
}

const codeOf = (ch) => {
  if (/^[a-z]$/i.test(ch)) return `Key${ch.toUpperCase()}`;
  if (/^[0-9]$/.test(ch)) return `Digit${ch}`;
  if (ch === '\\') return 'Backslash';
  if (ch === ' ') return 'Space';
  if (ch === 'Backspace' || ch === 'Enter') return ch;
  return '';
};

// One keystroke into the field: offered first to the field's own key handlers (the "\\" layer, Enter/Esc of the panel);
// when none of them takes it, it is applied like MathLive would.
export function feedKey(mf, key) {
  const ev = new KeyboardEvent('keydown', { key, code: codeOf(key), bubbles: true, cancelable: true, composed: true });
  mf.dispatchEvent(ev);
  if (ev.defaultPrevented) return;
  if (key === 'Backspace') mf.executeCommand('deleteBackward');
  else if (key === 'Enter') return;
  else mf.executeCommand(['typedText', key, { simulateKeystroke: true, focus: false, feedback: false }]);
}

export function attachPhoneInput(mf, el, { onChange = () => {} } = {}) {
  let prev = PAD;
  let composing = false;
  const reset = () => { el.value = PAD; prev = PAD; try { el.setSelectionRange(PAD.length, PAD.length); } catch { /* ignore */ } };
  reset();

  // MathLive shows its caret only while it believes it has focus; the real focus is in the textarea, so tell it.
  const sink = () => mf.shadowRoot?.querySelector('.ML__keyboard-sink');
  const STYLE = ':host(.phone-focus) .ML__caret::after { visibility: visible !important; border-left: 2px solid var(--primary, #4F47BD); animation: ML__caret-blink 1.06s step-end infinite; }';
  const style = document.createElement('style'); style.dataset.phone = '1'; style.textContent = STYLE; mf.shadowRoot?.appendChild(style);
  const showCaret = () => mf.classList.add('phone-focus');
  const hideCaret = () => mf.classList.remove('phone-focus');
  if (document.activeElement === el) showCaret();

  function apply() {
    const next = el.value;
    const { removed, added } = diffEdit(prev, next);
    prev = next;
    for (let i = 0; i < removed; i += 1) feedKey(mf, 'Backspace');
    for (const ch of added) feedKey(mf, ch === '\n' ? 'Enter' : ch);
    onChange();
    if (!composing) reset();
  }
  const onInput = () => apply();
  const onStart = () => { composing = true; };
  const onEnd = () => { composing = false; apply(); };
  // moving the caret inside the filler or selecting must not leave stale state
  const onSelect = () => { if (!composing && el.value !== PAD) reset(); };

  el.addEventListener('input', onInput);
  el.addEventListener('compositionstart', onStart);
  el.addEventListener('compositionend', onEnd);
  el.addEventListener('focus', showCaret);
  el.addEventListener('blur', hideCaret);
  el.addEventListener('select', onSelect);
  return () => {
    el.removeEventListener('input', onInput);
    el.removeEventListener('compositionstart', onStart);
    el.removeEventListener('compositionend', onEnd);
    el.removeEventListener('focus', showCaret);
    el.removeEventListener('blur', hideCaret);
    el.removeEventListener('select', onSelect);
    hideCaret(); style.remove();
  };
}

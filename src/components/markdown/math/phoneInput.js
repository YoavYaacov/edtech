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

export const RESET_IDLE_MS = 700;

// A hardware keyboard on a tablet: the keys that move the caret or close the field never change the hidden field's text,
// so they are passed on to MathLive as they are (arrows, Home/End, Delete, Escape; Shift extends the selection).
const MOVES = {
  ArrowLeft: ['moveToPreviousChar', 'extendSelectionBackward'], ArrowRight: ['moveToNextChar', 'extendSelectionForward'],
  ArrowUp: ['moveUp', 'extendSelectionUpward'], ArrowDown: ['moveDown', 'extendSelectionDownward'],
  Home: ['moveToMathfieldStart', 'extendToMathFieldStart'], End: ['moveToMathfieldEnd', 'extendToMathFieldEnd'],
};
export function passKey(mf, e) {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return false;
  const move = MOVES[e.key];
  if (!move && e.key !== 'Delete' && e.key !== 'Escape') return false;
  // offered first to the field's own handlers (the "\\" list takes Up/Down, the board box takes Escape)
  const ev = new KeyboardEvent('keydown', { key: e.key, code: e.code || e.key, shiftKey: e.shiftKey, bubbles: true, cancelable: true, composed: true });
  mf.dispatchEvent(ev);
  e.preventDefault();
  if (ev.defaultPrevented) return true;
  if (move) mf.executeCommand(move[e.shiftKey ? 1 : 0]);
  else if (e.key === 'Delete') mf.executeCommand('deleteForward');
  return true;
}

// `log` (optional, diagnostics only: ?kbdebug=1) receives every raw event the phone keyboard sends, so a failure on a real device can be read back.
export function attachPhoneInput(mf, el, { onChange = () => {}, log = null } = {}) {
  let prev = PAD;
  let composing = false;
  let timer = null;
  const reset = () => { el.value = PAD; prev = PAD; try { el.setSelectionRange(PAD.length, PAD.length); } catch { /* ignore */ } };
  // The field is NEVER rewritten from inside an input/composition handler or while the keyboard is mid-word: Android keyboards keep their
  // own copy of the text around the caret, and rewriting the field underneath them makes them re-send characters (a doubled "4", a doubled "-").
  // The field keeps the typed text (the diff against `prev` is exact either way) and is refilled only after the keyboard has been idle.
  const scheduleReset = () => {
    clearTimeout(timer);
    // running out of filler (long Backspace hold) refills quickly; otherwise wait for the keyboard to go idle
    const delay = el.value.length <= 3 ? 30 : RESET_IDLE_MS;
    timer = setTimeout(() => { timer = null; if (!composing && el.value !== PAD) reset(); }, delay);
  };
  reset();

  // MathLive shows its caret only while it believes it has focus; the real focus is in the textarea, so tell it.
  const STYLE = ':host(.phone-focus) .ML__caret::after { visibility: visible !important; border-left: 2px solid var(--primary, #4F47BD); animation: ML__caret-blink 1.06s step-end infinite; }';
  const style = document.createElement('style'); style.dataset.phone = '1'; style.textContent = STYLE; mf.shadowRoot?.appendChild(style);
  const showCaret = () => mf.classList.add('phone-focus');
  const hideCaret = () => mf.classList.remove('phone-focus');
  if (document.activeElement === el) showCaret();

  function apply() {
    const next = el.value;
    if (next === prev) { scheduleReset(); return; } // same text again (a keyboard that reports one commit twice) is not an edit
    const { removed, added } = diffEdit(prev, next);
    prev = next;
    for (let i = 0; i < removed; i += 1) feedKey(mf, 'Backspace');
    for (const ch of added) feedKey(mf, ch === '\n' ? 'Enter' : ch);
    onChange();
    scheduleReset();
  }
  const trace = (e) => log?.(`${e.type}${e.inputType ? ` ${e.inputType}` : ''}${e.data != null ? ` "${e.data}"` : ''}${e.isComposing ? ' (composing)' : ''} | field=${[...el.value].filter((c) => c !== '\u200b').join('')}`);
  const onInput = (e) => { trace(e); apply(); log?.(`   -> ${mf.getValue('latex')}`); };
  const onStart = (e) => { trace(e); composing = true; clearTimeout(timer); };
  const onEnd = (e) => { trace(e); composing = false; apply(); };
  const onFocus = () => { showCaret(); if (!composing) reset(); };
  const onBefore = (e) => trace(e);
  const onKeyDown = (e) => { if (passKey(mf, e)) onChange(); };

  el.addEventListener('beforeinput', onBefore);
  el.addEventListener('keydown', onKeyDown);
  el.addEventListener('input', onInput);
  el.addEventListener('compositionstart', onStart);
  el.addEventListener('compositionend', onEnd);
  el.addEventListener('focus', onFocus);
  el.addEventListener('blur', hideCaret);
  return () => {
    clearTimeout(timer);
    el.removeEventListener('beforeinput', onBefore);
    el.removeEventListener('keydown', onKeyDown);
    el.removeEventListener('input', onInput);
    el.removeEventListener('compositionstart', onStart);
    el.removeEventListener('compositionend', onEnd);
    el.removeEventListener('focus', onFocus);
    el.removeEventListener('blur', hideCaret);
    hideCaret(); style.remove();
  };
}

// Phone keyboards (Android/Gboard, iOS) do not send Backspace/Ctrl+Z keydowns into the hidden contenteditable that MathLive
// listens to: deleting, undo and redo arrive only as `beforeinput` events, which MathLive ignores. Map them to its commands.
// When a real keydown is handled the browser cancels the beforeinput, so desktop never runs both.
export const INPUT_COMMANDS = {
  deleteContentBackward: 'deleteBackward', deleteContentForward: 'deleteForward',
  deleteWordBackward: 'deletePreviousWord', deleteWordForward: 'deleteNextWord',
  deleteSoftLineBackward: 'deleteToGroupStart', deleteHardLineBackward: 'deleteToGroupStart',
  historyUndo: 'undo', historyRedo: 'redo',
};

// Returns a detach function. `mf` only needs executeCommand(); `sink` is the keyboard-sink element.
export function attachNativeInput(mf, sink) {
  if (!sink) return () => {};
  const onBeforeInput = (e) => {
    const cmd = INPUT_COMMANDS[e.inputType];
    if (!cmd || e.isComposing) return; // while composing a word MathLive follows the composition events itself
    e.preventDefault(); e.stopImmediatePropagation();
    mf.executeCommand(cmd);
  };
  sink.addEventListener('beforeinput', onBeforeInput, true);
  return () => sink.removeEventListener('beforeinput', onBeforeInput, true);
}

// Which on-screen keyboard variant the formula field asks for. Predictive ("text") keyboards compose each word and only
// finish it late, which MathLive shows as a highlighted, unformatted word (an upright yellow f in f(x)). Keyboards without
// prediction ("email") type every character directly, so letters become maths at once. Overridable for comparison on a
// device with ?kb=text (temporary, until the choice is confirmed on real phones).
export function sinkInputMode(search = typeof location === 'undefined' ? '' : location.search) {
  const kb = new URLSearchParams(search).get('kb');
  return kb === 'text' ? 'text' : 'email';
}

// A touch device (finger, no hardware keyboard) types through the phone's own keyboard into a hidden field (see phoneInput.js).
// Mouse + hardware keyboard (computer) is unchanged. `?kb=desktop` forces the computer path on a phone, for comparison.
export function isTouchDevice(search = typeof location === 'undefined' ? '' : location.search,
  coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) {
  if (new URLSearchParams(search).get('kb') === 'desktop') return false;
  return Boolean(coarse);
}

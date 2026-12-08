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

// Touch devices get MathLive's own in-app math keyboard (like iDroo) instead of the phone's keyboard: no IME, no composition,
// no unformatted text before conversion, caret and deletion handled entirely by MathLive. `?kb=native` opts back into the
// phone keyboard (for comparison). Desktop (mouse + hardware keyboard) is unchanged.
export function wantsAppKeyboard(search = typeof location === 'undefined' ? '' : location.search, coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) {
  const kb = new URLSearchParams(search).get('kb');
  if (kb === 'native' || kb === 'text' || kb === 'email') return false;
  return Boolean(coarse);
}

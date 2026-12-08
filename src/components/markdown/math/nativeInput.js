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

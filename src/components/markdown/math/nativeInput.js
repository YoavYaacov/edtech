// Phone keyboards (Android/Gboard, iOS) do not send Backspace/Ctrl+Z keydowns into the hidden contenteditable that MathLive
// listens to: deleting, undo and redo arrive only as `beforeinput` events, which MathLive ignores. Map them to its commands.
// When a real keydown is handled the browser cancels the beforeinput, so desktop never runs both.
export const INPUT_COMMANDS = {
  deleteContentBackward: 'deleteBackward', deleteContentForward: 'deleteForward',
  deleteWordBackward: 'deletePreviousWord', deleteWordForward: 'deleteNextWord',
  deleteSoftLineBackward: 'deleteToGroupStart', deleteHardLineBackward: 'deleteToGroupStart',
  historyUndo: 'undo', historyRedo: 'redo',
};

// Composition (predictive keyboards: Gboard, Samsung, iOS). MathLive shows composed text as a highlighted, unformatted
// "composition" atom and converts it to maths only when the keyboard ends the composition — which phone keyboards do
// late (or never while a word is being typed), leaving e.g. an upright, highlighted f in f(x). Instead of waiting, every
// composition update is typed immediately as maths: the diff against what was already typed is applied (extra characters
// deleted, new ones typed), so letters become normal math characters at once and Backspace inside a word works.
export function diffComposition(prev, next) {
  let i = 0;
  while (i < prev.length && i < next.length && prev[i] === next[i]) i += 1;
  return { deletes: prev.length - i, insert: next.slice(i) };
}

// Returns a detach function. `mf` only needs executeCommand(); `sink` is the keyboard-sink element.
export function attachNativeInput(mf, sink) {
  if (!sink) return () => {};
  const root = sink.getRootNode?.() ?? sink;
  let typed = '';
  let composing = false;
  const apply = (data) => {
    const { deletes, insert } = diffComposition(typed, data ?? '');
    for (let k = 0; k < deletes; k += 1) mf.executeCommand('deleteBackward');
    if (insert) mf.executeCommand(['typedText', insert, { simulateKeystroke: true }]);
    typed = data ?? '';
  };
  // Registered on the shadow root in the capture phase so it runs before MathLive's own listeners on the sink.
  const onComposition = (e) => {
    if (e.target !== sink) return;
    e.stopImmediatePropagation();
    if (e.type === 'compositionstart') { typed = ''; composing = true; }
    else if (e.type === 'compositionupdate') apply(e.data);
    else { if ((e.data ?? typed) !== typed) apply(e.data); typed = ''; composing = false; sink.textContent = ''; }
  };
  // MathLive's own `input` listener re-selects the sink's text unless *it* knows a composition is running (it no longer does,
  // because we take over those events): that would make the keyboard drop and restart the composition after every letter.
  const onInput = (e) => { if (composing && e.target === sink) e.stopImmediatePropagation(); };
  root.addEventListener('input', onInput, true);
  const COMPOSITION = ['compositionstart', 'compositionupdate', 'compositionend'];
  COMPOSITION.forEach((n) => root.addEventListener(n, onComposition, true));
  const onBeforeInput = (e) => {
    const cmd = INPUT_COMMANDS[e.inputType];
    if (!cmd || e.isComposing) return; // while composing a word MathLive follows the composition events itself
    e.preventDefault(); e.stopImmediatePropagation();
    mf.executeCommand(cmd);
  };
  sink.addEventListener('beforeinput', onBeforeInput, true);
  return () => {
    sink.removeEventListener('beforeinput', onBeforeInput, true);
    root.removeEventListener('input', onInput, true);
    COMPOSITION.forEach((n) => root.removeEventListener(n, onComposition, true));
  };
}

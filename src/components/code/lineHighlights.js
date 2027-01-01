// CodeMirror extension: lines the teacher highlights in a live lesson. A soft band across the whole line plus a bar
// at its start, so the mark is seen by shape and not only by colour. Lines are 1-based; lines past the end are ignored.
import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';

const mark = Decoration.line({ class: 'cm-live-hl' });

export function lineHighlights(lines) {
  const list = [...new Set((lines ?? []).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
  if (!list.length) return [];
  return EditorView.decorations.compute(['doc'], (state) => {
    const b = new RangeSetBuilder();
    for (const n of list) if (n <= state.doc.lines) { const l = state.doc.line(n); b.add(l.from, l.from, mark); }
    return b.finish();
  });
}

// CodeMirror extension: makes the block structure of the code visible while students type.
//  * every "{" and its "}" get the same strong pastel colour, one colour per nesting level;
//  * the lines inside a block get a very light band of that colour, starting at the block's indent column,
//    so nested blocks read as nested steps;
//  * a brace with no partner is boxed with a dashed outline (no red/green: shape carries the meaning);
//  * with the cursor next to a brace, its partner is outlined too (bracketMatching does the lookup).
import { RangeSetBuilder, StateField } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import { scanBraces, levelOf, bandStyle } from './braceScan';

const braceMarks = Array.from({ length: 7 }, (_, l) => Decoration.mark({ class: l ? `cm-brace cm-brace-l${l}` : 'cm-brace' }));
const unmatchedMark = Decoration.mark({ class: 'cm-brace cm-brace-unmatched', attributes: { title: 'סוגר בלי בן זוג' } });
const lineDecos = new Map();
const lineDeco = (depth) => {
  if (!lineDecos.has(depth)) lineDecos.set(depth, Decoration.line({ attributes: { style: `background-image: ${bandStyle(depth)}` } }));
  return lineDecos.get(depth);
};

function build(doc) {
  const { braces, lineDepth } = scanBraces(doc.toString());
  const b = new RangeSetBuilder();
  // line and mark decorations must be added in document order: walk lines, adding each line's braces after it
  let bi = 0;
  for (let ln = 1; ln <= doc.lines; ln += 1) {
    const line = doc.line(ln);
    const d = lineDepth[ln - 1] ?? 0;
    if (d > 0) b.add(line.from, line.from, lineDeco(d));
    while (bi < braces.length && braces[bi].pos <= line.to) {
      const br = braces[bi];
      b.add(br.pos, br.pos + 1, br.match < 0 ? unmatchedMark : braceMarks[levelOf(br.depth)]);
      bi += 1;
    }
  }
  return b.finish();
}

const field = StateField.define({
  create: (state) => build(state.doc),
  update: (deco, tr) => (tr.docChanged ? build(tr.state.doc) : deco),
  provide: (f) => EditorView.decorations.from(f),
});

const theme = EditorView.baseTheme({
  '.cm-brace': { fontWeight: '700' },
  '.cm-brace-l1': { color: 'var(--code-brace-1)' },
  '.cm-brace-l2': { color: 'var(--code-brace-2)' },
  '.cm-brace-l3': { color: 'var(--code-brace-3)' },
  '.cm-brace-l4': { color: 'var(--code-brace-4)' },
  '.cm-brace-l5': { color: 'var(--code-brace-5)' },
  '.cm-brace-l6': { color: 'var(--code-brace-6)' },
  '.cm-brace-unmatched': { color: 'var(--text)', outline: '1.5px dashed var(--text-muted)', outlineOffset: '1px', borderRadius: '2px' },
  // the partner highlight of bracketMatching: an outline instead of a colour, so the level colour stays visible
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'transparent', outline: '1.5px solid currentColor', borderRadius: '2px' },
  '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'transparent' },
});

// one shared instance, so re-rendering the editor never re-creates the field
const extension = [field, theme];
export function blockColors() {
  return extension;
}

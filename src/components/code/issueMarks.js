// CodeMirror extension: the places the pre-submit check (codeChecks.js) pointed at. The line gets a dashed frame and a
// small chip at its end ("; ?" / "{ ?") with the explanation as its tooltip. Shape and text carry the meaning, not
// colour. The marks move with the text while the student edits; the page clears them when the answer changes.
import { RangeSetBuilder, StateField } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';

class Chip extends WidgetType {
  constructor(label, title) { super(); this.label = label; this.title = title; }
  eq(o) { return o.label === this.label && o.title === this.title; }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-issue-chip';
    el.textContent = this.label;
    el.title = this.title;
    el.setAttribute('aria-label', this.title);
    return el;
  }
  ignoreEvent() { return false; }
}
const lineMark = Decoration.line({ class: 'cm-issue-line' });

export function issueMarks(issues) {
  const list = (issues ?? []).filter((x) => Number.isFinite(x?.line));
  const build = (doc) => {
    const b = new RangeSetBuilder();
    const byLine = new Map();
    for (const it of list) if (it.line >= 1 && it.line <= doc.lines) byLine.set(it.line, [...(byLine.get(it.line) ?? []), it]);
    [...byLine.keys()].sort((a, c) => a - c).forEach((ln) => {
      const line = doc.line(ln);
      const items = byLine.get(ln);
      b.add(line.from, line.from, lineMark);
      b.add(line.to, line.to, Decoration.widget({ widget: new Chip(`${items.map((x) => x.ch).join(' ')} ?`, items.map((x) => x.text).filter(Boolean).join(' · ')), side: 1 }));
    });
    return b.finish();
  };
  const field = StateField.define({
    create: (state) => build(state.doc),
    update: (deco, tr) => deco.map(tr.changes),
    provide: (f) => EditorView.decorations.from(f),
  });
  return [field, theme];
}

const theme = EditorView.baseTheme({
  '.cm-issue-line': { outline: '1.5px dashed var(--text-muted)', outlineOffset: '-1px', borderRadius: '4px' },
  '.cm-issue-chip': {
    display: 'inline-block', marginInlineStart: '8px', padding: '0 6px', borderRadius: '999px', fontSize: '0.85em',
    fontWeight: '700', lineHeight: '1.5', border: '1.5px dashed var(--text-muted)', color: 'var(--text)',
    background: 'var(--surface)', cursor: 'help',
  },
});

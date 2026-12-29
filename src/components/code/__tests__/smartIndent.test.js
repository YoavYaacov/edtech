import { describe, expect, it } from 'vitest';
import { EditorState, EditorSelection } from '@codemirror/state';
import { java } from '@codemirror/lang-java';
import { indentUnit, indentOnInput, StreamLanguage } from '@codemirror/language';
import { csharp } from '@codemirror/legacy-modes/mode/clike';
import { insertNewlineAndIndent } from '@codemirror/commands';
import { closeBrackets, insertBracket } from '@codemirror/autocomplete';
import { computeIndent, smartIndent } from '../smartIndent';

describe('computeIndent', () => {
  it.each([
    ['public class Main\n', '', 4],             // after a header: one step in (until "{" is typed)
    ['public class Main\n', '{', 0],            // Allman brace under its header
    ['public class Main\n{\n', '', 4],
    ['class A\n{\n    void f()\n', '{}', 4],
    ['class A\n{\n    void f()\n    {\n        int x = 1;\n', '', 8],
    ['class A\n{\n    void f()\n    {\n        int x = 1;\n', '}', 4],
    ['class A {\n    void f() {\n        x();\n', '}', 4],
    ['class A {\n    void f() {\n        if (x)\n            y();\n', '', 8],   // back out after a braceless body
    ['class A {\n    void f() {\n        if (x)\n', '{', 8],
    ['switch (x)\n{\n    case 1:\n        a();\n', 'case 2:', 4],
    ['class A\n{\n    @Override\n', '', 4],
    ['class A\n{\n    // a note\n', '', 4],
    ['int f() {\n  // your code here\n', '', 2],   // follows the starter code's own indentation
    ['', '', 0],
  ])('%j / %j → %i', (before, after, want) => {
    expect(computeIndent(before, after)).toBe(want);
  });
});

const type = (st, ch) => insertBracket(st, ch)?.state ?? st.update({ changes: { from: st.selection.main.head, insert: ch }, selection: EditorSelection.cursor(st.selection.main.head + 1), userEvent: 'input.type' }).state;
const enter = (st) => { let out = st; insertNewlineAndIndent({ state: st, dispatch: (tr) => { out = tr.state; } }); return out; };
const typeLine = (st, text) => { let s = st; for (const ch of text) s = type(s, ch); return s; };

describe('typing Allman code with auto-closed brackets', () => {
  for (const [name, lang] of [['Java', java()], ['C#', StreamLanguage.define(csharp)]]) {
    it(`${name}: braces land under their headers and bodies one step in`, () => {
      let st = EditorState.create({ doc: '', extensions: [lang, indentUnit.of('    '), indentOnInput(), closeBrackets(), smartIndent(4)] });
      st = enter(typeLine(st, 'public class Main'));
      st = enter(type(st, '{'));
      st = enter(typeLine(st, 'static void Main()'));
      st = enter(type(st, '{'));
      st = typeLine(st, 'int x = 1;');
      expect(st.doc.toString()).toBe('public class Main\n{\n    static void Main()\n    {\n        int x = 1;\n    }\n}');
    });
  }
});

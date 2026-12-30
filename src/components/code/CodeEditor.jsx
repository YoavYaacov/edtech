import { useEffect, useMemo, useRef } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { java } from '@codemirror/lang-java';
import { indentUnit, StreamLanguage } from '@codemirror/language';
import { csharp } from '@codemirror/legacy-modes/mode/clike';
import { EditorView } from '@codemirror/view';
import { blockColors } from './blockColors';
import { issueMarks } from './issueMarks';
import { smartIndent } from './smartIndent';
import styles from './CodeEditor.module.css';

// Code is always LTR. 4-space indentation, no auto-formatter
// (a formatter would break the Allman brace convention).
// Auto-indent: Enter starts the new line at the block's indent, typing "{" or "}" on its own line re-indents it,
// Tab indents (Shift+Tab un-indents), Backspace in leading spaces removes one indent step.
// blockColors: one pastel colour per nesting level for each "{ }" pair and a light band for the lines inside it.
// No line wrapping: a long line stays one line and the code scrolls sideways (the line numbers stay put, the bands
// run the full width). A wrapped line broke the indentation and cut the bands mid-line, unreadable on a phone.
// The font size comes from CodeEditor.module.css (a bit smaller on narrow screens).
const theme = EditorView.theme({
  '&': { fontSize: 'var(--code-editor-fs, 14.5px)', backgroundColor: 'var(--surface)' },
  '.cm-content, .cm-gutters': { fontFamily: 'var(--font-code)' },
  '.cm-scroller': { lineHeight: '1.6', overscrollBehaviorX: 'contain' },
  '.cm-gutters': { backgroundColor: 'var(--surface-sunken)', color: 'var(--text-muted)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'rgba(91, 83, 201, 0.05)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--lavender-50)' },
  '&.cm-focused': { outline: 'none' },
});

const languageExtensions = { java: [java()], csharp: [StreamLanguage.define(csharp)] };
const indentRules = smartIndent(4);

// issues: places to point at ([{ line, ch, text }], from codeChecks.js); focus: { line, n } moves the cursor to the end of
// that line and scrolls it into view (n changes on every request, so the same line can be asked for twice).
export default function CodeEditor({ value, onChange, language = 'java', readOnly = false, minHeight = '180px', label, issues = null, focus = null }) {
  const cm = useRef(null);
  const marks = useMemo(() => (issues?.length ? issueMarks(issues) : []), [issues]);
  const extensions = [theme, indentUnit.of('    '), blockColors(), indentRules, marks, ...(languageExtensions[language] ?? [])];
  useEffect(() => {
    if (!focus?.line) return undefined;
    const timer = setTimeout(() => {
      const view = cm.current?.view;
      if (!view) return;
      const line = view.state.doc.line(Math.min(Math.max(1, focus.line), view.state.doc.lines));
      view.dispatch({ selection: { anchor: line.to }, effects: EditorView.scrollIntoView(line.to, { y: 'center' }) });
    }, 350);
    return () => clearTimeout(timer);
  }, [focus?.line, focus?.n]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`${styles.wrap} ${readOnly ? styles.readOnly : ''}`} dir="ltr">
      <CodeMirror
        ref={cm}
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        editable={!readOnly}
        minHeight={minHeight}
        extensions={extensions}
        aria-label={label}
        basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: !readOnly, autocompletion: false, tabSize: 4 }}
      />
    </div>
  );
}

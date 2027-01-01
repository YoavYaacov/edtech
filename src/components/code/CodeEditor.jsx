import { useEffect, useMemo, useRef } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { java } from '@codemirror/lang-java';
import { HighlightStyle, indentUnit, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { csharp } from '@codemirror/legacy-modes/mode/clike';
import { EditorView } from '@codemirror/view';
import { blockColors } from './blockColors';
import { issueMarks } from './issueMarks';
import { smartIndent } from './smartIndent';
import { lineHighlights } from './lineHighlights';
import { codeCompletion } from './javaCompletion';
import { useResolvedTheme } from '../../lib/useResolvedTheme';
import styles from './CodeEditor.module.css';

// Code is always LTR. 4-space indentation, no auto-formatter
// (a formatter would break the Allman brace convention).
// Auto-indent: Enter starts the new line at the block's indent, typing "{" or "}" on its own line re-indents it,
// Tab indents (Shift+Tab un-indents), Backspace in leading spaces removes one indent step.
// blockColors: one pastel colour per nesting level for each "{ }" pair and a light band for the lines inside it.
// No line wrapping: a long line stays one line and the code scrolls sideways (the line numbers stay put, the bands
// run the full width). A wrapped line broke the indentation and cut the bands mid-line, unreadable on a phone.
// The font size comes from CodeEditor.module.css (a bit smaller on narrow screens).
// Colours come from tokens.css, so the editor follows the app's light/dark mode. The editor also has to KNOW which mode is on
// (its built-in selection, cursor and bracket colours depend on it), so there is one theme object per mode.
// (Without this, the editor library adds its own white background in every mode.)
const themeSpec = {
  '&': { fontSize: 'var(--code-editor-fs, 14.5px)', backgroundColor: 'var(--surface)', color: 'var(--text)' },
  '.cm-content, .cm-gutters': { fontFamily: 'var(--font-code)' },
  '.cm-content': { caretColor: 'var(--text)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text)' },
  '.cm-scroller': { lineHeight: '1.6', overscrollBehaviorX: 'contain' },
  '.cm-gutters': { backgroundColor: 'var(--surface-sunken)', color: 'var(--text-muted)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'var(--code-active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--lavender-50)' },
  '&.cm-focused': { outline: 'none' },
};
const editorThemes = { light: EditorView.theme(themeSpec, { dark: false }), dark: EditorView.theme(themeSpec, { dark: true }) };

// Syntax colours: light = CodeMirror's default palette (unchanged look), dark = lighter versions of the same hues (tokens.css).
const highlight = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.meta, color: 'var(--code-meta)' },
  { tag: tags.keyword, color: 'var(--code-keyword)' },
  { tag: [tags.atom, tags.bool, tags.url, tags.contentSeparator, tags.labelName], color: 'var(--code-atom)' },
  { tag: [tags.literal, tags.inserted], color: 'var(--code-literal)' },
  { tag: [tags.string, tags.deleted], color: 'var(--code-string)' },
  { tag: [tags.regexp, tags.escape, tags.special(tags.string)], color: 'var(--code-special)' },
  { tag: tags.definition(tags.variableName), color: 'var(--code-def)' },
  { tag: tags.local(tags.variableName), color: 'var(--code-local)' },
  { tag: [tags.typeName, tags.namespace], color: 'var(--code-type)' },
  { tag: tags.className, color: 'var(--code-class)' },
  { tag: [tags.special(tags.variableName), tags.macroName], color: 'var(--code-macro)' },
  { tag: tags.definition(tags.propertyName), color: 'var(--code-prop-def)' },
  { tag: tags.comment, color: 'var(--code-comment)' },
  { tag: tags.invalid, color: 'var(--code-invalid)' },
]));

const languageExtensions = { java: [java()], csharp: [StreamLanguage.define(csharp)] };
const indentRules = smartIndent(4);

// issues: places to point at ([{ line, ch, text }], from codeChecks.js); focus: { line, n } moves the cursor to the end of
// that line and scrolls it into view (n changes on every request, so the same line can be asked for twice).
// Live lesson only (all optional, off by default): fontSize (px), highlights (1-based lines), completion (word list),
// fill (the editor takes its parent's height and scrolls inside), onView(view) gives the editor view once it exists,
// onUpdate(viewUpdate) reports every update (cursor moves included).
export default function CodeEditor({ value, onChange, language = 'java', readOnly = false, minHeight = '180px', label, issues = null, focus = null,
  fontSize = null, highlights = null, completion = false, fill = false, onView = null, onUpdate = null }) {
  const cm = useRef(null);
  const marks = useMemo(() => (issues?.length ? issueMarks(issues) : []), [issues]);
  const hlKey = (highlights ?? []).join(',');
  const hl = useMemo(() => lineHighlights(highlights), [hlKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const complete = useMemo(() => (completion ? [codeCompletion(language)] : []), [completion, language]);
  const mode = useResolvedTheme();
  const extensions = [highlight, indentUnit.of('    '), blockColors(), indentRules, marks, hl, ...complete, ...(languageExtensions[language] ?? [])];
  useEffect(() => { if (onView && cm.current?.view) onView(cm.current.view); });   // eslint-disable-line react-hooks/exhaustive-deps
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
    <div className={`${styles.wrap} ${readOnly ? styles.readOnly : ''} ${fill ? styles.fill : ''}`} dir="ltr"
      style={fontSize ? { '--code-editor-fs': `${fontSize}px` } : undefined}>
      <CodeMirror
        ref={cm}
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        editable={!readOnly}
        minHeight={fill ? undefined : minHeight}
        height={fill ? '100%' : undefined}
        extensions={extensions}
        onUpdate={onUpdate ?? undefined}
        theme={editorThemes[mode]}
        aria-label={label}
        basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: !readOnly, autocompletion: completion, tabSize: 4 }}
      />
    </div>
  );
}

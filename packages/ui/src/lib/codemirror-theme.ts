import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

// Every color is a Quiet Studio variable, so the editor follows the `html.dark` class without reconfiguring.
const editorTheme = EditorView.theme({
  "&": { backgroundColor: "transparent", color: "var(--qs-on-surface)" },
  // CodeMirror's base theme pins the scroller to `monospace`; inherit so the code font setting applies.
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "inherit" },
  ".cm-content": { caretColor: "var(--qs-on-surface)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--qs-on-surface)" },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "var(--qs-on-surface-muted)",
    border: "none",
  },
  // The base theme paints the current line number on a fixed light blue, which glares in dark mode.
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--qs-on-surface)" },
  ".cm-placeholder":{ color: "var(--qs-on-surface-muted)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    { backgroundColor: "var(--qs-primary-container)" },
});

// The `on-*-container` tokens keep WCAG AA contrast on the card in both themes.
const highlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: "var(--qs-on-primary-container)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--qs-on-emerald-container)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--qs-on-amber-container)" },
  { tag: [t.typeName, t.className, t.namespace, t.macroName], color: "var(--qs-on-terracotta-container)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.propertyName], color: "var(--qs-on-sky-container)" },
  { tag: [t.comment, t.docComment], color: "var(--qs-on-surface-muted)", fontStyle: "italic" },
  { tag: [t.invalid], color: "var(--qs-on-error-container)" },
  { tag: [t.punctuation, t.operator, t.bracket, t.separator], color: "var(--qs-on-surface-variant)" },
]);

export const codeMirrorTheme = [editorTheme, syntaxHighlighting(highlightStyle)];

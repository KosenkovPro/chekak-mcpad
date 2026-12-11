/**
 * The CodeMirror theme of MCPad.
 *
 * The theme only refers to CSS custom properties. Nothing here contains a
 * colour value, so switching the application theme repaints the editor without
 * recreating the editor state.
 */

import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";

/** The syntax highlighting of MCPad. */
export const mcpadHighlightStyle = HighlightStyle.define([
  { tag: tags.heading, color: "var(--mcpad-color-semantic-text-primary)", fontWeight: "600" },
  { tag: tags.heading1, color: "var(--mcpad-color-semantic-text-primary)", fontWeight: "700" },
  { tag: tags.heading2, color: "var(--mcpad-color-semantic-text-primary)", fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.link, color: "var(--mcpad-color-semantic-text-link)" },
  { tag: tags.url, color: "var(--mcpad-color-semantic-text-link)" },
  { tag: tags.monospace, color: "var(--mcpad-color-semantic-text-code)" },
  { tag: tags.quote, color: "var(--mcpad-color-semantic-text-secondary)", fontStyle: "italic" },
  // The text of a list item is the text of the note: it keeps the colour of
  // the paragraph, in the preview and in the source.
  { tag: tags.comment, color: "var(--mcpad-color-semantic-text-muted)", fontStyle: "italic" },
  { tag: tags.keyword, color: "var(--mcpad-color-semantic-accent-default)" },
  { tag: tags.string, color: "var(--mcpad-color-semantic-status-success)" },
  { tag: tags.number, color: "var(--mcpad-color-semantic-status-warning)" },
  { tag: tags.bool, color: "var(--mcpad-color-semantic-status-info)" },
  { tag: tags.tagName, color: "var(--mcpad-color-semantic-status-danger)" },
]);

/** The size of the letters of the editor, with the zoom already applied. */
const EDITOR_FONT_SIZE =
  "var(--mcpad-editor-font-size-md, var(--mcpad-typography-font-size-editor))";

/** The height of a line of the editor. */
const EDITOR_LINE_HEIGHT =
  "var(--mcpad-editor-line-height, var(--mcpad-typography-line-height-normal))";

/** The editor theme, driven by the design tokens of the active theme. */
export const mcpadEditorTheme = EditorView.theme(
  {
    "&": {
      color: "var(--mcpad-editor-fg)",
      backgroundColor: "var(--mcpad-editor-bg)",
      height: "100%",
      fontSize: EDITOR_FONT_SIZE,
      // The height of the line belongs to the whole editor, therefore the
      // numbers of the gutter stand exactly at the height of their lines.
      lineHeight: EDITOR_LINE_HEIGHT,
    },
    "&.cm-focused": {
      outline: "none",
    },
    // The base theme of CodeMirror sets 1.4 on the scroller, the token wins.
    ".cm-scroller": {
      lineHeight: EDITOR_LINE_HEIGHT,
    },
    ".cm-content": {
      caretColor: "var(--mcpad-editor-cursor)",
      fontFamily: "var(--mcpad-typography-font-family-mono)",
      // The bottom padding keeps the last line clear of the status bar.
      padding: "var(--mcpad-spacing-md, 8px) 0 32px",
      // A readable width: the column of the text keeps 700px and stands in
      // the middle of the editor together with the gutter.
      flex: "0 1 700px",
      maxWidth: "700px",
      marginRight: "auto",
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "var(--mcpad-editor-cursor)",
      borderLeftWidth: "1px",
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
      backgroundColor: "var(--mcpad-editor-selection)",
    },
    ".cm-gutters": {
      backgroundColor: "var(--mcpad-editor-gutter)",
      color: "var(--mcpad-color-semantic-editor-gutter-text)",
      border: "none",
      fontFamily: "var(--mcpad-typography-font-family-sans)",
      fontSize: "var(--mcpad-typography-font-size-md)",
      // A number is as tall as the line it belongs to, whatever its own size is.
      lineHeight: `calc(${EDITOR_FONT_SIZE} * ${EDITOR_LINE_HEIGHT})`,
      // The gutter stays next to the column of the text, the pair is centred.
      marginLeft: "auto",
    },
    ".cm-lineNumbers .cm-gutterElement": {
      padding: "0 0 0 38px",
      minWidth: "61px",
      textAlign: "right",
      fontVariantNumeric: "tabular-nums",
    },
    ".cm-foldGutter .cm-gutterElement": {
      width: "28px",
      padding: "0",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
    },
    ".cm-activeLine": {
      backgroundColor: "var(--mcpad-color-semantic-editor-active-line)",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "var(--mcpad-color-semantic-editor-active-line)",
    },
    ".cm-matchingBracket, .cm-nonmatchingBracket": {
      backgroundColor: "var(--mcpad-color-semantic-editor-matching-bracket)",
      outline: "none",
    },
    ".cm-selectionMatch": {
      backgroundColor: "var(--mcpad-color-semantic-editor-find-match)",
    },
    ".cm-panels": {
      backgroundColor: "var(--mcpad-bg-raised)",
      color: "var(--mcpad-fg)",
    },
    ".cm-searchMatch": {
      backgroundColor: "var(--mcpad-color-semantic-editor-find-match)",
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "var(--mcpad-color-semantic-editor-find-match-current)",
    },
  },
  { dark: true },
);

/** The highlighter extension, built from the token driven style. */
export const mcpadHighlighting = syntaxHighlighting(mcpadHighlightStyle);

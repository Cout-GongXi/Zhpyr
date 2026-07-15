import {
  Compartment,
  Facet,
  Transaction,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { ThemeId } from "../theme";

export const editorThemeIdFacet = Facet.define<ThemeId, ThemeId>({
  combine: (values) => values.at(-1) ?? "light",
});

const editorThemeCompartment = new Compartment();

const semanticEditorThemeSpec = {
  "&": {
    height: "100%",
    backgroundColor: "var(--editor-bg)",
    color: "var(--text-primary)",
  },
  ".cm-scroller": {
    overflow: "auto",
    overflowAnchor: "none",
    scrollBehavior: "auto",
    "--editor-line-height": "30.94px",
    fontFamily:
      'var(--editor-font, ui-serif, Charter, "Bitstream Charter", "Noto Serif SC", "Songti SC", serif)',
    fontSize: "17px",
    lineHeight: "var(--editor-line-height)",
  },
  ".cm-content": {
    width: "calc(100% - 48px)",
    maxWidth: "760px",
    minHeight: "100%",
    margin: "0 auto",
    padding: "48px 0 160px",
    caretColor: "var(--caret-color)",
    flexGrow: "0",
    flexShrink: "1",
  },
  ".cm-line": {
    padding: "0 2px",
  },
  ".cm-gutters": {
    display: "none",
    color: "var(--text-muted)",
    backgroundColor: "var(--editor-bg)",
    borderRightColor: "var(--border-subtle)",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--caret-color)",
  },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--selection-bg) !important",
  },
  ".cm-activeLine": {
    backgroundColor: "transparent",
  },
  "&.cm-focused": {
    outline: "none",
  },
};

const semanticHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--syntax-keyword)" },
  {
    tag: [tags.name, tags.deleted, tags.character, tags.propertyName],
    color: "var(--syntax-name)",
  },
  {
    tag: [tags.function(tags.variableName), tags.labelName],
    color: "var(--syntax-function)",
  },
  {
    tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)],
    color: "var(--syntax-constant)",
  },
  {
    tag: [tags.definition(tags.name), tags.separator],
    color: "var(--syntax-definition)",
  },
  {
    tag: [tags.typeName, tags.className, tags.number, tags.changed, tags.annotation],
    color: "var(--syntax-type)",
  },
  {
    tag: [tags.operator, tags.operatorKeyword, tags.url, tags.escape, tags.regexp],
    color: "var(--syntax-operator)",
  },
  {
    tag: [tags.meta, tags.comment],
    color: "var(--syntax-comment)",
    fontStyle: "italic",
  },
  { tag: [tags.string, tags.inserted], color: "var(--syntax-string)" },
  { tag: tags.invalid, color: "var(--danger-color)" },
]);

function editorThemeConfiguration(themeId: ThemeId): Extension {
  return [
    editorThemeIdFacet.of(themeId),
    EditorView.theme(semanticEditorThemeSpec, { dark: themeId === "dark" }),
    syntaxHighlighting(semanticHighlightStyle),
  ];
}

export function editorTheme(themeId: ThemeId): Extension {
  return editorThemeCompartment.of(editorThemeConfiguration(themeId));
}

export function setEditorTheme(view: EditorView, themeId: ThemeId): void {
  if (view.state.facet(editorThemeIdFacet) === themeId) return;
  view.dispatch({
    effects: editorThemeCompartment.reconfigure(
      editorThemeConfiguration(themeId),
    ),
    annotations: Transaction.addToHistory.of(false),
  });
}

export function setEditorStateTheme(state: EditorState, themeId: ThemeId): EditorState {
  if (state.facet(editorThemeIdFacet) === themeId) return state;
  return state.update({
    effects: editorThemeCompartment.reconfigure(editorThemeConfiguration(themeId)),
    annotations: Transaction.addToHistory.of(false),
  }).state;
}

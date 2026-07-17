import {
  Compartment,
  Facet,
  Transaction,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { atomicColorSchemeFacet } from "@zphyr/atomic-editor";
import { themeDefinition, type ThemeId } from "../theme";

export const editorThemeIdFacet = Facet.define<ThemeId, ThemeId>({
  combine: (values) => values.at(-1) ?? "paper",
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
    fontSize: "calc(var(--editor-body-size, 17px) * var(--editor-zoom, 1))",
    lineHeight: "var(--editor-line-height)",
  },
  ".cm-content": {
    width: "min(calc(100% - clamp(24px, 8vw, 160px)), clamp(62ch, calc(52ch + 18vw), 92ch))",
    maxWidth: "none",
    minHeight: "100%",
    margin: "0 auto",
    padding: "48px 0 0",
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

function editorThemeConfiguration(themeId: ThemeId): Extension {
  return [
    editorThemeIdFacet.of(themeId),
    atomicColorSchemeFacet.of(themeDefinition(themeId).scheme),
    EditorView.theme(semanticEditorThemeSpec, { dark: themeDefinition(themeId).scheme === "dark" }),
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

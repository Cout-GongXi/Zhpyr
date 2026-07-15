import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  Annotation,
  Compartment,
  EditorState,
  Facet,
  Transaction,
  type Extension,
} from "@codemirror/state";
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
  type ViewUpdate,
} from "@codemirror/view";
import { markdownProfile } from "./markdown-profile";
import { typoraCommandKeymap } from "./typora-mode/commands";
import { typoraMode } from "./typora-mode";
import {
  beginViewComposition,
  endViewComposition,
  runOrDeferWidgetUpdate,
} from "./typora-mode/composition-guard";
import { documentContextFacet } from "./typora-mode/widgets/image";
import { assetOperationHistory } from "./typora-mode/image-assets";
import {
  outlineCallbackFacet,
  outlinePlugin,
  type OutlineSnapshot,
} from "./typora-mode/outline";
import {
  editorTheme,
  setEditorTheme as reconfigureEditorTheme,
} from "./theme";
import type { ThemeId } from "../theme";

export type EditorMode = "typora" | "source";

export const editorModeFacet = Facet.define<EditorMode, EditorMode>({
  combine: (values) => values.at(-1) ?? "typora",
});

export interface CreateEditorOptions {
  parent: HTMLElement;
  document?: string;
  editable?: boolean;
  documentPath?: string;
  documentId?: string;
  themeId?: ThemeId;
  editorMode?: EditorMode;
  onDocumentChange?: (update: ViewUpdate) => void;
  onOutlineChange?: (snapshot: OutlineSnapshot) => void;
}

export const documentLoad = Annotation.define<boolean>();
const editableCompartment = new Compartment();
const documentContextCompartment = new Compartment();
const editorModeCompartment = new Compartment();
const pendingEditorModes = new WeakMap<EditorView, EditorMode>();
const pendingEditorModeUpdates = new WeakMap<EditorView, () => void>();

const sourceModeTheme = EditorView.theme({
  "&.cm-editor-source .cm-scroller": {
    fontFamily:
      'ui-monospace, "SFMono-Regular", "Cascadia Code", "Roboto Mono", Consolas, monospace',
    fontSize: "14px",
    lineHeight: "1.65",
  },
  "&.cm-editor-source .cm-content": {
    width: "auto",
    maxWidth: "none",
    margin: "0",
    padding: "24px 20px 140px 8px",
    flexGrow: "1",
  },
  "&.cm-editor-source .cm-gutters": {
    display: "flex",
  },
  "&.cm-editor-source .cm-activeLine, &.cm-editor-source .cm-activeLineGutter": {
    backgroundColor: "var(--surface-hover)",
  },
});

const sourceModeCompositionGuard = EditorView.domEventHandlers({
  compositionstart(_event, view) {
    beginViewComposition(view);
    return false;
  },
  compositionupdate(_event, view) {
    beginViewComposition(view);
    return false;
  },
  compositionend(_event, view) {
    endViewComposition(view);
    return false;
  },
});

function editorModeConfiguration(mode: EditorMode): Extension {
  if (mode === "source") {
    return [
      editorModeFacet.of(mode),
      EditorView.editorAttributes.of({ class: "cm-editor-source" }),
      lineNumbers(),
      highlightActiveLineGutter(),
      sourceModeTheme,
      sourceModeCompositionGuard,
      outlinePlugin,
    ];
  }

  return [editorModeFacet.of(mode), typoraMode()];
}

export function createEditor({
  parent,
  document = "",
  editable = true,
  documentPath,
  documentId,
  themeId = "light",
  editorMode = "typora",
  onDocumentChange,
  onOutlineChange,
}: CreateEditorOptions): EditorView {
  const state = EditorState.create({
    doc: document,
    extensions: [
      history(),
      highlightSpecialChars(),
      drawSelection(),
      dropCursor(),
      rectangularSelection(),
      highlightActiveLine(),
      EditorState.allowMultipleSelections.of(true),
      editorTheme(themeId),
      editableCompartment.of(EditorView.editable.of(editable)),
      documentContextCompartment.of(
        documentContextFacet.of({
          documentId: documentId ?? null,
          documentPath: documentPath ?? null,
        }),
      ),
      outlineCallbackFacet.of(onOutlineChange ?? null),
      EditorView.lineWrapping,
      keymap.of([...typoraCommandKeymap, ...defaultKeymap, ...historyKeymap]),
      markdownProfile,
      assetOperationHistory,
      editorModeCompartment.of(editorModeConfiguration(editorMode)),
      EditorView.updateListener.of((update) => {
        const isDocumentLoad = update.transactions.some((transaction) =>
          transaction.annotation(documentLoad),
        );
        if (update.docChanged && !isDocumentLoad) onDocumentChange?.(update);
      }),
      EditorView.contentAttributes.of({
        spellcheck: "true",
        autocorrect: "on",
        autocapitalize: "sentences",
        "data-gramm": "false",
      }),
    ],
  });

  return new EditorView({ state, parent });
}

export function setEditorTheme(view: EditorView, themeId: ThemeId): void {
  reconfigureEditorTheme(view, themeId);
}

export function setEditorMode(view: EditorView, mode: EditorMode): void {
  pendingEditorModes.set(view, mode);
  let applyMode = pendingEditorModeUpdates.get(view);
  if (!applyMode) {
    applyMode = () => {
      pendingEditorModeUpdates.delete(view);
      const nextMode = pendingEditorModes.get(view);
      pendingEditorModes.delete(view);
      if (
        !nextMode ||
        view.destroyed ||
        view.state.facet(editorModeFacet) === nextMode
      ) {
        return;
      }
      const anchor = view.visibleRanges[0]?.from ?? view.viewport.from;
      view.dispatch({
        effects: [
          editorModeCompartment.reconfigure(editorModeConfiguration(nextMode)),
          EditorView.scrollIntoView(anchor, { y: "start" }),
        ],
        annotations: Transaction.addToHistory.of(false),
      });
      view.focus();
    };
    pendingEditorModeUpdates.set(view, applyMode);
  }
  runOrDeferWidgetUpdate(view, applyMode);
}

export function appendDocumentChunk(view: EditorView, text: string): void {
  if (!text) return;
  view.dispatch({
    changes: { from: view.state.doc.length, insert: text },
    annotations: [documentLoad.of(true), Transaction.addToHistory.of(false)],
  });
}

export function setEditorEditable(view: EditorView, editable: boolean): void {
  view.dispatch({
    effects: editableCompartment.reconfigure(EditorView.editable.of(editable)),
  });
}

export function setEditorDocumentContext(
  view: EditorView,
  documentId: string,
  documentPath?: string,
): void {
  view.dispatch({
    effects: documentContextCompartment.reconfigure(
      documentContextFacet.of({
        documentId,
        documentPath: documentPath ?? null,
      }),
    ),
  });
}

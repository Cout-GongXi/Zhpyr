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
  WidgetGeometryRegistry,
  widgetGeometryRegistryFacet,
} from "./typora-mode/widgets/height-cache";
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
import { lineOnlyTripleClickExtension } from "./line-selection";

export type EditorMode = "typora" | "source";

export const editorModeFacet = Facet.define<EditorMode, EditorMode>({
  combine: (values) => values.at(-1) ?? "typora",
});

export interface CreateEditorStateOptions {
  document?: string;
  editable?: boolean;
  documentPath?: string;
  documentId?: string;
  themeId?: ThemeId;
  editorMode?: EditorMode;
  geometryRegistry?: WidgetGeometryRegistry;
  deferTyporaGeometry?: boolean;
  onDocumentChange?: (update: ViewUpdate) => void;
  onOutlineChange?: (snapshot: OutlineSnapshot) => void;
}

export interface CreateEditorOptions extends CreateEditorStateOptions {
  parent: HTMLElement;
}

export const documentLoad = Annotation.define<boolean>();
const editableCompartment = new Compartment();
const documentContextCompartment = new Compartment();
const editorModeCompartment = new Compartment();
const pendingEditorModes = new WeakMap<EditorView, EditorMode>();
const pendingEditorModeUpdates = new WeakMap<EditorView, () => void>();
const deferredTyporaGeometry = new WeakSet<EditorView>();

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

function deferredTyporaConfiguration(): Extension {
  return [
    editorModeFacet.of("typora"),
    EditorView.editorAttributes.of({ class: "cm-editor-loading" }),
    outlinePlugin,
  ];
}

export function createEditorState({
  document = "",
  editable = true,
  documentPath,
  documentId,
  themeId = "light",
  editorMode = "typora",
  geometryRegistry = new WidgetGeometryRegistry(documentId ?? "untitled"),
  deferTyporaGeometry = false,
  onDocumentChange,
  onOutlineChange,
}: CreateEditorStateOptions): EditorState {
  return EditorState.create({
    doc: document,
    extensions: [
      history(),
      highlightSpecialChars(),
      drawSelection(),
      dropCursor(),
      rectangularSelection(),
      lineOnlyTripleClickExtension,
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
      widgetGeometryRegistryFacet.of(geometryRegistry),
      editorModeCompartment.of(
        deferTyporaGeometry && editorMode === "typora"
          ? deferredTyporaConfiguration()
          : editorModeConfiguration(editorMode),
      ),
      EditorView.updateListener.of((update) => {
        if (import.meta.env.DEV && window.__ZPHYR_TRANSACTION_AUDIT__) {
          window.__ZPHYR_TRANSACTION_AUDIT__.transactions += update.transactions.length;
        }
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

}

export function createEditor(options: CreateEditorOptions): EditorView {
  const state = createEditorState(options);
  const view = new EditorView({ state, parent: options.parent });
  if (options.deferTyporaGeometry && (options.editorMode ?? "typora") === "typora") {
    deferredTyporaGeometry.add(view);
  }
  return view;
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
        (view.state.facet(editorModeFacet) === nextMode &&
          !deferredTyporaGeometry.has(view))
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
      deferredTyporaGeometry.delete(view);
      view.focus();
    };
    pendingEditorModeUpdates.set(view, applyMode);
  }
  runOrDeferWidgetUpdate(view, applyMode);
}

export function enableDeferredEditorGeometry(view: EditorView): void {
  if (!deferredTyporaGeometry.has(view)) return;
  enableEditorGeometry(view, view.state.facet(editorModeFacet));
}

export function enableEditorGeometry(view: EditorView, mode: EditorMode): void {
  view.dispatch({
    effects: editorModeCompartment.reconfigure(editorModeConfiguration(mode)),
    annotations: Transaction.addToHistory.of(false),
  });
  deferredTyporaGeometry.delete(view);
  view.requestMeasure();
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

export function setEditorStateEditable(state: EditorState, editable: boolean): EditorState {
  return state.update({
    effects: editableCompartment.reconfigure(EditorView.editable.of(editable)),
    annotations: Transaction.addToHistory.of(false),
  }).state;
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

export function setEditorStateDocumentContext(
  state: EditorState,
  documentId: string,
  documentPath?: string,
): EditorState {
  return state.update({
    effects: documentContextCompartment.reconfigure(
      documentContextFacet.of({
        documentId,
        documentPath: documentPath ?? null,
      }),
    ),
    annotations: Transaction.addToHistory.of(false),
  }).state;
}

export function setEditorStateMode(state: EditorState, mode: EditorMode): EditorState {
  if (state.facet(editorModeFacet) === mode) return state;
  return state.update({
    effects: editorModeCompartment.reconfigure(editorModeConfiguration(mode)),
    annotations: Transaction.addToHistory.of(false),
  }).state;
}

export function enableEditorStateGeometry(state: EditorState, mode: EditorMode): EditorState {
  return state.update({
    effects: editorModeCompartment.reconfigure(editorModeConfiguration(mode)),
    annotations: Transaction.addToHistory.of(false),
  }).state;
}

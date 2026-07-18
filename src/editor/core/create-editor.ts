import { history } from "@codemirror/commands";
import {
  Compartment,
  EditorState,
  Facet,
  type Extension,
} from "@codemirror/state";
import {
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightSpecialChars,
  rectangularSelection,
  type ViewUpdate,
} from "@codemirror/view";
import {
  atomicDocumentContextFacet,
  atomicEditorExtensions,
  atomicOutlineObserver,
  atomicPlatformServicesFacet,
  atomicTransactionOrigin,
  type AtomicOutlineSnapshot,
  type AtomicEditorMode,
  type AtomicPlatformServices,
} from "@zphyr/atomic-editor";
import {
  editorTheme,
  setEditorTheme as reconfigureEditorTheme,
} from "../theme";
import type { ThemeId } from "../../theme";
import { lineOnlyTripleClickExtension } from "../line-selection";
import { zphyrAtomicPlatformServices } from "../atomic-platform";
import { documentLoad, withoutHistory } from "./transactions";

export { documentLoad } from "./transactions";
export type EditorMode = AtomicEditorMode;

export const editorModeFacet = Facet.define<EditorMode, EditorMode>({
  combine: (values) => values.at(-1) ?? "wysiwyg",
});

export interface CreateEditorStateOptions {
  document?: string;
  editable?: boolean;
  documentPath?: string;
  documentId?: string;
  themeId?: ThemeId;
  editorMode?: EditorMode;
  platformServices?: Partial<AtomicPlatformServices>;
  onOutlineChange?: (snapshot: AtomicOutlineSnapshot) => void;
  onDocumentChange?: (update: ViewUpdate) => void;
  onEditorUpdate?: (update: ViewUpdate) => void;
}

export interface CreateEditorOptions extends CreateEditorStateOptions {
  parent: HTMLElement;
}

const editableCompartment = new Compartment();
const documentContextCompartment = new Compartment();
const editorModeCompartment = new Compartment();
const pendingModes = new WeakMap<EditorView, EditorMode>();
const composingViews = new WeakSet<EditorView>();

const compositionModeGuard = EditorView.domEventHandlers({
  compositionstart(_event, view) {
    composingViews.add(view);
    return false;
  },
  compositionupdate(_event, view) {
    composingViews.add(view);
    return false;
  },
  compositionend(_event, view) {
    queueMicrotask(() => {
      composingViews.delete(view);
      const pending = pendingModes.get(view);
      if (!pending) return;
      pendingModes.delete(view);
      applyEditorMode(view, pending);
    });
    return false;
  },
});
function editorModeConfiguration(
  mode: EditorMode,
  platformServices: Partial<AtomicPlatformServices> = {},
): Extension {
  return [
    editorModeFacet.of(mode),
    atomicEditorExtensions({ mode, platform: platformServices }),
  ];
}

export function createEditorState({
  document = "",
  editable = true,
  documentPath,
  documentId,
  themeId = "paper",
  editorMode = "wysiwyg",
  platformServices = zphyrAtomicPlatformServices,
  onOutlineChange,
  onDocumentChange,
  onEditorUpdate,
}: CreateEditorStateOptions): EditorState {
  const state = EditorState.create({
    doc: document,
    extensions: [
      history(),
      EditorState.transactionExtender.of((transaction) => {
        if (
          !transaction.docChanged ||
          transaction.annotation(atomicTransactionOrigin)
        ) {
          return null;
        }
        return {
          annotations: atomicTransactionOrigin.of(
            transaction.annotation(documentLoad) ? "load" : "user",
          ),
        };
      }),
      highlightSpecialChars(),
      dropCursor(),
      rectangularSelection(),
      lineOnlyTripleClickExtension,
      highlightActiveLine(),
      EditorState.allowMultipleSelections.of(true),
      editorTheme(themeId),
      editableCompartment.of(EditorView.editable.of(editable)),
      documentContextCompartment.of(
        atomicDocumentContextFacet.of({
          documentId: documentId ?? null,
          documentPath: documentPath ?? null,
        }),
      ),
      EditorView.lineWrapping,
      compositionModeGuard,
      editorModeCompartment.of(
        editorModeConfiguration(editorMode, platformServices),
      ),
      onOutlineChange ? atomicOutlineObserver(onOutlineChange) : [],
      EditorView.updateListener.of((update) => {
        onEditorUpdate?.(update);
        if (import.meta.env.DEV && window.__ZPHYR_TRANSACTION_AUDIT__) {
          window.__ZPHYR_TRANSACTION_AUDIT__.transactions += update.transactions.filter(
            (transaction) => transaction.docChanged,
          ).length;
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
  return state;
}

export function createEditor(options: CreateEditorOptions): EditorView {
  options.parent.classList.add("atomic-cm-editor");
  return new EditorView({
    state: createEditorState(options),
    parent: options.parent,
  });
}

export function setEditorTheme(view: EditorView, themeId: ThemeId): void {
  reconfigureEditorTheme(view, themeId);
}

export function setEditorMode(view: EditorView, mode: EditorMode): void {
  if (view.composing || composingViews.has(view)) {
    pendingModes.set(view, mode);
    return;
  }
  applyEditorMode(view, mode);
}

function applyEditorMode(view: EditorView, mode: EditorMode): void {
  if (view.state.facet(editorModeFacet) === mode) return;
  const selection = view.state.selection.main;
  view.dispatch({
    effects: [
      editorModeCompartment.reconfigure(
        editorModeConfiguration(mode, view.state.facet(atomicPlatformServicesFacet)),
      ),
      EditorView.scrollIntoView(selection, { y: "center" }),
    ],
    annotations: withoutHistory,
  });
  view.requestMeasure();
}

export function setEditorStateEditable(
  state: EditorState,
  editable: boolean,
): EditorState {
  return state.update({
    effects: editableCompartment.reconfigure(EditorView.editable.of(editable)),
    annotations: withoutHistory,
  }).state;
}

export function setEditorStateDocumentContext(
  state: EditorState,
  documentId: string,
  documentPath?: string,
): EditorState {
  return state.update({
    effects: documentContextCompartment.reconfigure(
      atomicDocumentContextFacet.of({
        documentId,
        documentPath: documentPath ?? null,
      }),
    ),
    annotations: withoutHistory,
  }).state;
}

export function setEditorStateMode(
  state: EditorState,
  mode: EditorMode,
): EditorState {
  if (state.facet(editorModeFacet) === mode) return state;
  const platform = state.facet(atomicPlatformServicesFacet);
  const next = state.update({
    effects: editorModeCompartment.reconfigure(
      editorModeConfiguration(mode, platform),
    ),
    annotations: withoutHistory,
  }).state;
  return next;
}

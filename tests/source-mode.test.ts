// @vitest-environment jsdom

import { undo } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createEditor,
  editorModeFacet,
  setEditorMode,
} from "../src/editor/core/create-editor";
import { useUiStore } from "../src/stores/ui";

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.replaceChildren();
});

function createModeView(source: string, onDocumentChange = vi.fn()): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  view = createEditor({ parent, document: source, onDocumentChange });
  return view;
}

describe("Atomic source editor mode", () => {
  it("stores only the mode id in Pinia and toggles it", () => {
    setActivePinia(createPinia());
    const ui = useUiStore();

    expect(ui.editorMode).toBe("wysiwyg");
    ui.toggleEditorMode();
    expect(ui.editorMode).toBe("source");
    ui.toggleEditorMode();
    expect(ui.editorMode).toBe("wysiwyg");
    expect("document" in ui).toBe(false);
  });

  it("reconfigures the same view between Atomic preview and source", async () => {
    const editor = createModeView("# Heading\n\noutside");
    await Promise.resolve();
    expect(editor.dom.classList.contains("cm-atomic-live-preview")).toBe(true);

    setEditorMode(editor, "source");
    await Promise.resolve();
    expect(editor.state.facet(editorModeFacet)).toBe("source");
    expect(editor.dom.classList.contains("cm-atomic-source")).toBe(true);
    expect(editor.dom.querySelector(".cm-lineNumbers")).not.toBeNull();

    setEditorMode(editor, "wysiwyg");
    await Promise.resolve();
    expect(editor.state.facet(editorModeFacet)).toBe("wysiwyg");
    expect(editor.dom.classList.contains("cm-atomic-live-preview")).toBe(true);
  });

  it("preserves document, multi-selection and history across mode changes", () => {
    const onDocumentChange = vi.fn();
    const source = "alpha\nbeta\ngamma";
    const editor = createModeView(source, onDocumentChange);
    editor.dispatch({
      selection: EditorSelection.create([
        EditorSelection.cursor(1),
        EditorSelection.cursor(source.indexOf("gamma") + 2),
      ]),
    });
    editor.dispatch({
      changes: { from: source.length, insert: "!" },
      userEvent: "input.type",
    });
    const documentBeforeMode = editor.state.doc;
    const selectionBeforeMode = editor.state.selection.toJSON();
    onDocumentChange.mockClear();

    setEditorMode(editor, "source");

    expect(editor.state.doc).toBe(documentBeforeMode);
    expect(editor.state.selection.toJSON()).toEqual(selectionBeforeMode);
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(undo(editor)).toBe(true);
    expect(editor.state.doc.toString()).toBe(source);
    expect(editor.state.facet(editorModeFacet)).toBe("source");
  });

  it("anchors mode reconfiguration to the current selection", () => {
    const source = Array.from({ length: 80 }, (_, index) => `line ${index}`).join("\n");
    const editor = createModeView(source);
    const cursor = source.indexOf("line 64") + 4;
    editor.dispatch({ selection: EditorSelection.cursor(cursor) });
    const dispatch = vi.spyOn(editor, "dispatch");

    setEditorMode(editor, "source");

    expect(editor.state.selection.main.head).toBe(cursor);
    expect(dispatch).toHaveBeenCalledOnce();
    const transactionSpec = dispatch.mock.calls[0]?.[0] as { effects?: readonly unknown[] };
    expect(transactionSpec.effects).toHaveLength(2);
  });

  it("defers mode reconfiguration until native composition ends", async () => {
    const editor = createModeView("# 中文");
    editor.contentDOM.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "中" }),
    );
    setEditorMode(editor, "source");
    expect(editor.state.facet(editorModeFacet)).toBe("wysiwyg");

    editor.contentDOM.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中" }),
    );
    await Promise.resolve();
    expect(editor.state.facet(editorModeFacet)).toBe("source");
  });
});

// @vitest-environment jsdom

import { undo } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { createPinia, setActivePinia } from "pinia";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createEditor,
  editorModeFacet,
  setEditorMode,
} from "../src/editor/create-editor";
import { useUiStore } from "../src/stores/ui";

let view: EditorView | null = null;
let originalRangeClientRects: typeof Range.prototype.getClientRects | undefined;

beforeAll(() => {
  originalRangeClientRects = Range.prototype.getClientRects;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

afterAll(() => {
  if (originalRangeClientRects) {
    Range.prototype.getClientRects = originalRangeClientRects;
  } else {
    delete (Range.prototype as Partial<Range>).getClientRects;
  }
});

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

describe("source editor mode", () => {
  it("stores only the mode id in Pinia and toggles it", () => {
    setActivePinia(createPinia());
    const ui = useUiStore();

    expect(ui.editorMode).toBe("typora");
    ui.toggleEditorMode();
    expect(ui.editorMode).toBe("source");
    ui.toggleEditorMode();
    expect(ui.editorMode).toBe("typora");
    expect("document" in ui).toBe(false);
  });

  it("removes Typora widgets and enables source gutters in the same view", async () => {
    const source = "# Heading\n\n<div>preview</div>\n\noutside";
    const editor = createModeView(source);
    editor.dispatch({ selection: { anchor: source.length } });
    await Promise.resolve();

    expect(editor.dom.querySelector(".cm-md-html-widget")).not.toBeNull();
    setEditorMode(editor, "source");
    await Promise.resolve();

    expect(editor.state.facet(editorModeFacet)).toBe("source");
    expect(editor.dom.classList.contains("cm-editor-source")).toBe(true);
    expect(editor.dom.querySelector(".cm-md-html-widget")).toBeNull();
    expect(editor.dom.querySelector(".cm-lineNumbers")).not.toBeNull();

    setEditorMode(editor, "typora");
    await Promise.resolve();
    expect(editor.state.facet(editorModeFacet)).toBe("typora");
    expect(editor.dom.classList.contains("cm-editor-source")).toBe(false);
    expect(editor.dom.querySelector(".cm-md-html-widget")).not.toBeNull();
  });

  it("preserves document, multi-selection and history across mode changes", async () => {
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
    await Promise.resolve();

    expect(editor.state.doc).toBe(documentBeforeMode);
    expect(editor.state.selection.toJSON()).toEqual(selectionBeforeMode);
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(undo(editor)).toBe(true);
    expect(editor.state.doc.toString()).toBe(source);
    expect(editor.state.facet(editorModeFacet)).toBe("source");
  });

  it("anchors the first visible document position through CodeMirror scroll effects", () => {
    const editor = createModeView("one\ntwo\nthree");
    const anchor = editor.visibleRanges[0]?.from ?? editor.viewport.from;
    const dispatch = vi.spyOn(editor, "dispatch");

    setEditorMode(editor, "source");

    const effects = dispatch.mock.calls[0]?.[0]?.effects;
    expect(Array.isArray(effects)).toBe(true);
    const scrollTarget = (effects as Array<{ value: unknown }>)[1]?.value as {
      range: { from: number };
      y: string;
    };
    expect(scrollTarget.range.from).toBe(anchor);
    expect(scrollTarget.y).toBe("start");
  });

  it("defers mode reconfiguration until composition ends", async () => {
    const source = "<div>preview</div>\n\noutside";
    const editor = createModeView(source);
    editor.dispatch({ selection: { anchor: source.length } });
    await Promise.resolve();
    const widget = editor.dom.querySelector(".cm-md-html-widget");

    editor.contentDOM.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "中" }),
    );
    setEditorMode(editor, "source");
    setEditorMode(editor, "typora");

    editor.contentDOM.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中" }),
    );
    await Promise.resolve();

    expect(editor.state.facet(editorModeFacet)).toBe("typora");
    expect(editor.dom.querySelector(".cm-md-html-widget")).toBe(widget);

    editor.contentDOM.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "中" }),
    );
    setEditorMode(editor, "source");

    expect(editor.state.facet(editorModeFacet)).toBe("typora");
    expect(editor.dom.querySelector(".cm-md-html-widget")).toBe(widget);

    editor.contentDOM.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中" }),
    );
    await Promise.resolve();

    expect(editor.state.facet(editorModeFacet)).toBe("source");
    expect(editor.dom.querySelector(".cm-md-html-widget")).toBeNull();

    editor.contentDOM.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "文" }),
    );
    setEditorMode(editor, "typora");
    expect(editor.state.facet(editorModeFacet)).toBe("source");

    editor.contentDOM.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "文" }),
    );
    await Promise.resolve();
    expect(editor.state.facet(editorModeFacet)).toBe("typora");
    await vi.waitFor(() => {
      expect(editor.dom.querySelector(".cm-md-html-widget")).not.toBeNull();
    });
  });
});

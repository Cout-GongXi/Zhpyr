// @vitest-environment jsdom

import { history, redo, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { markdownProfile } from "../src/editor/markdown-profile";
import { typoraMode } from "../src/editor/typora-mode";
import {
  assetOperationHistory,
  replaceImageDestination,
  setImageScale,
  setImageWidth,
  type ImageActionDetails,
} from "../src/editor/typora-mode/image-assets";

let view: EditorView | null = null;
let originalRangeClientRects: typeof Range.prototype.getClientRects | undefined;

beforeAll(() => {
  originalRangeClientRects = Range.prototype.getClientRects;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

afterAll(() => {
  if (originalRangeClientRects) Range.prototype.getClientRects = originalRangeClientRects;
  else delete (Range.prototype as Partial<Range>).getClientRects;
});

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.replaceChildren();
  clearMocks();
});

function createView(source: string, selection = source.length): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc: source,
      selection: { anchor: selection },
      extensions: [history(), markdownProfile, typoraMode(), assetOperationHistory],
    }),
  });
  return view;
}

function details(source: string): ImageActionDetails {
  const imageSource = "image.png";
  const urlFrom = source.indexOf(imageSource);
  const imageTo = source.indexOf(")") + 1;
  return {
    documentId: "document-1",
    source: imageSource,
    imageFrom: 0,
    imageTo,
    urlFrom,
    urlTo: urlFrom + imageSource.length,
    attributeFrom: null,
    attributeTo: null,
    width: null,
    alt: "alt",
    representation: "markdown",
    zoom: 100,
    local: true,
  };
}

describe("image attributes and asset history", () => {
  it("parses width as Lezer nodes and renders the active source above its preview", async () => {
    const source = "![alt](image.png){width=60%}\n\noutside";
    const editor = createView(source, source.indexOf("alt"));
    const names: string[] = [];
    syntaxTree(editor.state).iterate({ enter: (node) => void names.push(node.name) });
    await Promise.resolve();

    expect(names).toContain("ImageAttributes");
    expect(names).toContain("ImageWidthValue");
    expect(editor.dom.querySelector(".cm-md-image-source")).not.toBeNull();
    const preview = editor.dom.querySelector<HTMLElement>(
      ".cm-md-image-widget-active-preview",
    );
    expect(preview?.style.width).toBe("60%");
  });

  it("adds and replaces width through CodeMirror transactions", async () => {
    const source = "![alt](image.png)\n\noutside";
    const editor = createView(source);
    const image = details(source);
    expect(setImageWidth(editor, image, "72")).toBe(true);
    expect(editor.state.doc.toString()).toContain("{width=72%}");
    expect(undo(editor)).toBe(true);
    expect(editor.state.doc.toString()).toBe(source);

    const withWidth = "![alt](image.png){width=72%}\n\noutside";
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: withWidth } });
    const updated = {
      ...details(withWidth),
      attributeFrom: withWidth.indexOf("{width"),
      attributeTo: withWidth.indexOf("}") + 1,
      width: "72%",
    };
    expect(setImageWidth(editor, updated, "480px")).toBe(true);
    expect(editor.state.doc.toString()).toContain("{width=480px}");
  });

  it("links Markdown undo and redo to the Rust file-operation log", async () => {
    const commands: string[] = [];
    mockIPC((command) => {
      commands.push(command);
      return undefined;
    });
    const source = "![alt](image.png)\n\noutside";
    const editor = createView(source);
    replaceImageDestination(editor, details(source), "assets/image.png", "asset-1");
    expect(editor.state.doc.toString()).toContain("assets/image.png");

    expect(undo(editor)).toBe(true);
    await vi.waitFor(() => expect(commands).toContain("undo_asset_operation"));
    expect(editor.state.doc.toString()).toBe(source);

    expect(redo(editor)).toBe(true);
    await vi.waitFor(() => expect(commands).toContain("redo_asset_operation"));
    expect(editor.state.doc.toString()).toContain("assets/image.png");
  });

  it("parses safe HTML images and serializes locked zoom formats", async () => {
    const source = '<img src="assets/image.png" alt="image" style="zoom:80%;" />';
    const editor = createView(source, source.length);
    const names: string[] = [];
    syntaxTree(editor.state).iterate({ enter: (node) => void names.push(node.name) });
    await Promise.resolve();
    expect(names).toContain("HtmlImage");
    expect(editor.dom.querySelector(".cm-md-image-widget")).not.toBeNull();

    setImageScale(editor, {
      documentId: "document-1",
      source: "assets/image.png",
      imageFrom: 0,
      imageTo: source.length,
      urlFrom: source.indexOf("assets/image.png"),
      urlTo: source.indexOf("assets/image.png") + "assets/image.png".length,
      attributeFrom: null,
      attributeTo: null,
      width: null,
      alt: "image",
      representation: "html",
      zoom: 80,
      local: true,
    }, 100);
    expect(editor.state.doc.toString()).toBe("![image](assets/image.png)");
    expect(undo(editor)).toBe(true);
    expect(editor.state.doc.toString()).toBe(source);
  });

  it("writes non-100% zoom as an HTML image in one undoable transaction", () => {
    const source = "![alt](image.png)";
    const editor = createView(source);
    const requestMeasure = vi.spyOn(editor, "requestMeasure");
    setImageScale(editor, details(source), 67);
    expect(editor.state.doc.toString()).toBe(
      '<img src="image.png" alt="alt" style="zoom:67%;" />',
    );
    expect(requestMeasure).toHaveBeenCalled();
    expect(undo(editor)).toBe(true);
    expect(editor.state.doc.toString()).toBe(source);
  });

  it("removes Markdown width attributes when switching to zoom syntax", () => {
    const source = "![alt](image.png){width=60%}";
    const editor = createView(source);
    setImageScale(editor, {
      ...details(source),
      attributeFrom: source.indexOf("{width"),
      attributeTo: source.length,
      width: "60%",
    }, 67);

    expect(editor.state.doc.toString()).toBe(
      '<img src="image.png" alt="alt" style="zoom:67%;" />',
    );
  });
});

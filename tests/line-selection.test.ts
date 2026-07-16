// @vitest-environment jsdom

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lineOnlyTripleClick } from "../src/editor/line-selection";

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.replaceChildren();
});

describe("line-only triple click selection", () => {
  it("selects the current line content without the following line break", () => {
    const source = "first\nsecond\nthird";
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc: source }),
    });
    const second = view.state.doc.line(2);
    vi.spyOn(view, "posAtCoords").mockReturnValue(second.from + 2);
    const event = new MouseEvent("mousedown", { button: 0, detail: 3 });

    const style = lineOnlyTripleClick(view, event);
    const selection = style?.get(event, false, false);

    expect(selection?.main.from).toBe(second.from);
    expect(selection?.main.to).toBe(second.to);
    expect(view.state.doc.sliceString(selection!.main.from, selection!.main.to)).toBe("second");
    expect(source[selection!.main.to]).toBe("\n");
  });

  it("leaves ordinary clicks to CodeMirror", () => {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc: "line" }),
    });
    expect(lineOnlyTripleClick(
      view,
      new MouseEvent("mousedown", { button: 0, detail: 2 }),
    )).toBeNull();
  });
});

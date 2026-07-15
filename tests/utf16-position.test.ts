import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { changesToTextEdits } from "../src/editor/sync/edit-batcher";
import { offsetToUtf16Position } from "../src/editor/sync/utf16-position";

describe("UTF-16 edit positions", () => {
  it("uses zero-based lines and JS UTF-16 columns", () => {
    const state = EditorState.create({ doc: "中文😀abc\n第二行" });
    expect(offsetToUtf16Position(state.doc, 4)).toEqual({ line: 0, column: 4 });
    expect(offsetToUtf16Position(state.doc, 8)).toEqual({ line: 1, column: 0 });
  });

  it("serializes a transaction without flattening the whole document", () => {
    const state = EditorState.create({ doc: "中文😀abc\n第二行" });
    const transaction = state.update({ changes: { from: 2, to: 4, insert: "🎉" } });
    expect(changesToTextEdits(state, transaction.changes, 7)).toEqual([
      {
        fromLine: 0,
        fromUtf16Column: 2,
        toLine: 0,
        toUtf16Column: 4,
        insert: "🎉",
        revision: 7,
      },
    ]);
  });
});

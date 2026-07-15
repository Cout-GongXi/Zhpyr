import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

describe("large-document editing baseline", () => {
  it("applies a local edit without materializing a replacement document string", () => {
    const paragraph = "## 性能段落\n中文 mixed English 😀 [link](https://example.com) **bold**\n\n";
    const document = paragraph.repeat(30_000);
    const state = EditorState.create({ doc: document });
    const position = Math.floor(state.doc.length / 2);
    const started = performance.now();
    const transaction = state.update({ changes: { from: position, insert: "增量" } });
    const elapsed = performance.now() - started;

    expect(transaction.newDoc.length).toBe(state.doc.length + 2);
    expect(elapsed).toBeLessThan(2_000);
  });
});

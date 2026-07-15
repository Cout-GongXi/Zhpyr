import { EditorState } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { markdownProfile } from "../src/editor/markdown-profile";
import {
  changedSyntaxRanges,
  mergeViewportRanges,
} from "../src/editor/typora-mode/viewport-parser";

describe("viewport ranges", () => {
  it("merges overlapping overscan regions", () => {
    expect(
      mergeViewportRanges([
        { from: 100, to: 300 },
        { from: 0, to: 120 },
        { from: 500, to: 600 },
      ]),
    ).toEqual([
      { from: 0, to: 300 },
      { from: 500, to: 600 },
    ]);
  });

  it("expands a document change to nearby Markdown blocks only", () => {
    const spacer = "plain paragraph\n\n".repeat(2_000);
    const source = `# start\n\nfirst paragraph\n\n${spacer}| far | table |\n| --- | --- |\n| a | b |`;
    const state = EditorState.create({ doc: source, extensions: [markdownProfile] });
    const editAt = source.indexOf("first");
    const transaction = state.update({
      changes: { from: editAt, to: editAt + 5, insert: "edited" },
    });
    const ranges = changedSyntaxRanges({
      docChanged: true,
      state: transaction.state,
      changes: transaction.changes,
    } as ViewUpdate);

    expect(ranges).toHaveLength(1);
    expect(ranges[0].from).toBeLessThanOrEqual(editAt);
    expect(ranges[0].to).toBeLessThan(source.length / 4);
  });
});

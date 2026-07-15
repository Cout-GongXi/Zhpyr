import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import {
  completeFencedCodeTransaction,
  continueMarkdownBlockTransaction,
  createMarkdownTableTransaction,
} from "../src/editor/typora-mode/commands";

function continueAtEnd(document: string) {
  const state = EditorState.create({
    doc: document,
    selection: { anchor: document.length },
  });
  const spec = continueMarkdownBlockTransaction(state);
  expect(spec).not.toBeNull();
  return state.update(spec!);
}

describe("Markdown block continuation", () => {
  it("converts an empty pipe draft into a GFM table in one transaction", () => {
    const state = EditorState.create({
      doc: "| | |",
      selection: { anchor: 5 },
    });
    const spec = createMarkdownTableTransaction(state);
    expect(spec).not.toBeNull();
    const transaction = state.update(spec!);

    expect(transaction.newDoc.toString()).toBe(
      "|   |   |\n| --- | --- |\n|   |   |\n",
    );
    expect(transaction.newSelection.main.head).toBe(transaction.newDoc.length);
    expect(transaction.changes.empty).toBe(false);
  });

  it("creates tables at every cursor without collapsing multiple selections", () => {
    const document = "| |\n\n| | |";
    const state = EditorState.create({
      doc: document,
      selection: EditorSelection.create([
        EditorSelection.cursor(3),
        EditorSelection.cursor(document.length),
      ]),
      extensions: [EditorState.allowMultipleSelections.of(true)],
    });
    const transaction = state.update(createMarkdownTableTransaction(state)!);

    expect(transaction.newSelection.ranges).toHaveLength(2);
    expect(transaction.newDoc.toString()).toContain("| --- |");
    expect(transaction.newDoc.toString()).toContain("| --- | --- |");
  });

  it("creates an editable fenced block after a language fence", () => {
    const state = EditorState.create({
      doc: "```java",
      selection: { anchor: 7 },
    });
    const spec = completeFencedCodeTransaction(state);
    expect(spec).not.toBeNull();
    const transaction = state.update(spec!);

    expect(transaction.newDoc.toString()).toBe("```java\n\n```");
    expect(transaction.newSelection.main.head).toBe(8);
  });

  it("continues bullet and task-list items", () => {
    expect(continueAtEnd("- 项目").newDoc.toString()).toBe("- 项目\n- ");
    expect(continueAtEnd("- [x] 已完成").newDoc.toString()).toBe(
      "- [x] 已完成\n- [ ] ",
    );
  });

  it("increments ordered-list markers", () => {
    expect(continueAtEnd("9. item").newDoc.toString()).toBe("9. item\n10. ");
    expect(continueAtEnd("3) item").newDoc.toString()).toBe("3) item\n4) ");
  });

  it("exits an empty list item", () => {
    const transaction = continueAtEnd("  - ");
    expect(transaction.newDoc.toString()).toBe("");
    expect(transaction.newSelection.main.head).toBe(0);
  });

  it("continues and exits blockquotes", () => {
    expect(continueAtEnd("> 引用").newDoc.toString()).toBe("> 引用\n> ");
    expect(continueAtEnd("> ").newDoc.toString()).toBe("");
  });

  it("continues lists nested inside a blockquote", () => {
    expect(continueAtEnd("> 1. 项目").newDoc.toString()).toBe(
      "> 1. 项目\n> 2. ",
    );
    expect(continueAtEnd("> - [ ] 任务").newDoc.toString()).toBe(
      "> - [ ] 任务\n> - [ ] ",
    );
  });

  it("preserves valid multiple cursors", () => {
    const document = "- first\n- second";
    const state = EditorState.create({
      doc: document,
      selection: EditorSelection.create([
        EditorSelection.cursor(7),
        EditorSelection.cursor(document.length),
      ]),
      extensions: [EditorState.allowMultipleSelections.of(true)],
    });
    const spec = continueMarkdownBlockTransaction(state);
    expect(spec).not.toBeNull();
    const transaction = state.update(spec!);

    expect(transaction.newDoc.toString()).toBe("- first\n- \n- second\n- ");
    expect(transaction.newSelection.ranges.map((range) => range.head)).toEqual([
      10, 22,
    ]);
  });

  it("leaves Enter to CodeMirror when a selection is active", () => {
    const state = EditorState.create({
      doc: "- selected",
      selection: { anchor: 2, head: 10 },
    });
    expect(continueMarkdownBlockTransaction(state)).toBeNull();
  });
});

import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { wrapSelectionTransaction } from "../src/editor/typora-mode/commands";

describe("Markdown format commands", () => {
  it("places a valid cursor between bold markers for an empty selection", () => {
    const state = EditorState.create({ doc: "heading" });
    const transaction = state.update(wrapSelectionTransaction(state, "**", "**"));

    expect(transaction.newDoc.toString()).toBe("****heading");
    expect(transaction.newSelection.main.anchor).toBe(2);
    expect(transaction.newSelection.main.head).toBe(2);
  });

  it("keeps selected text selected after wrapping", () => {
    const state = EditorState.create({
      doc: "make bold now",
      selection: { anchor: 5, head: 9 },
    });
    const transaction = state.update(wrapSelectionTransaction(state, "**", "**"));

    expect(transaction.newDoc.toString()).toBe("make **bold** now");
    expect(transaction.newSelection.main.from).toBe(7);
    expect(transaction.newSelection.main.to).toBe(11);
  });

  it("preserves reverse selection direction", () => {
    const state = EditorState.create({
      doc: "bold",
      selection: EditorSelection.single(4, 0),
    });
    const transaction = state.update(wrapSelectionTransaction(state, "**", "**"));

    expect(transaction.newSelection.main.anchor).toBe(6);
    expect(transaction.newSelection.main.head).toBe(2);
  });

  it("maps multiple cursors through earlier inserted markers", () => {
    const state = EditorState.create({
      doc: "a b",
      selection: EditorSelection.create([
        EditorSelection.cursor(0),
        EditorSelection.cursor(3),
      ]),
      extensions: [EditorState.allowMultipleSelections.of(true)],
    });
    const transaction = state.update(wrapSelectionTransaction(state, "**", "**"));

    expect(transaction.newDoc.toString()).toBe("****a b****");
    expect(transaction.newSelection.ranges.map((range) => range.head)).toEqual([2, 9]);
  });
});

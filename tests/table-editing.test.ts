// @vitest-environment jsdom

import { history, undo } from "@codemirror/commands";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { markdownProfile } from "../src/editor/markdown-profile";
import { typoraMode } from "../src/editor/typora-mode";
import {
  activeTableCellField,
  parseMarkdownTable,
} from "../src/editor/typora-mode/widgets/table";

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

async function createTableView(
  source: string,
  cursor = source.length,
  extensions: Extension[] = [],
): Promise<HTMLElement> {
  const parent = document.createElement("div");
  document.body.append(parent);
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc: source,
      selection: { anchor: cursor },
      extensions: [history(), markdownProfile, typoraMode(), ...extensions],
    }),
  });
  await Promise.resolve();
  return parent;
}

function press(target: HTMLElement, key: string, init: KeyboardEventInit = {}): void {
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    }),
  );
}

async function activateCell(parent: HTMLElement, row: number, column: number): Promise<HTMLInputElement> {
  const rendered = parent.querySelector<HTMLButtonElement>(
    `.cm-md-table-cell-rendered[aria-label='编辑表格第 ${row + 1} 行第 ${column + 1} 列']`,
  )!;
  rendered.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }));
  let input: HTMLInputElement | null = null;
  await vi.waitFor(() => {
    input = parent.querySelector<HTMLInputElement>(
      `input[data-row-index='${row}'][data-column-index='${column}']`,
    );
    expect(input).not.toBeNull();
  });
  return input!;
}

describe("controlled table editing", () => {
  it("creates a table on Enter and focuses its first controlled input", async () => {
    const docUpdates: ViewUpdate[] = [];
    const parent = await createTableView("| | |", 5, [
      EditorView.updateListener.of((update) => {
        if (update.docChanged) docUpdates.push(update);
      }),
    ]);

    press(view!.contentDOM, "Enter");
    await vi.waitFor(() => {
      expect(parent.querySelectorAll("input[data-table-cell]")).toHaveLength(1);
      expect(parent.querySelectorAll(".cm-md-table-cell-rendered")).toHaveLength(3);
    });
    const first = parent.querySelector<HTMLInputElement>(
      "input[data-row-index='0'][data-column-index='0']",
    );
    await vi.waitFor(() => expect(document.activeElement).toBe(first));

    expect(view!.state.doc.toString()).toContain("| --- | --- |");
    expect(parent.querySelector(".cm-md-table-widget [contenteditable]")).toBeNull();
    expect(docUpdates).toHaveLength(1);
    expect(view!.state.field(activeTableCellField)).toEqual({
      tableFrom: 0,
      row: 0,
      column: 0,
    });
    expect("text" in (view!.state.field(activeTableCellField) ?? {})).toBe(false);
  });

  it("writes cell input into EditorState.doc and routes undo/redo to CodeMirror", async () => {
    const source = "| A | B |\n| --- | --- |\n| x | y |\n\noutside";
    const parent = await createTableView(source);
    const input = await activateCell(parent, 0, 0);
    input.value = "Alpha | beta";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
    await Promise.resolve();

    expect(view!.state.doc.toString()).toContain("Alpha \\| beta");
    expect(parent.querySelector(".cm-md-table-widget")).not.toBeNull();
    expect(parent.querySelector(".cm-md-table-source-line")).toBeNull();

    press(input, "z", { metaKey: true });
    await Promise.resolve();
    expect(view!.state.doc.toString()).toBe(source);

    press(input, "z", { metaKey: true, shiftKey: true });
    await Promise.resolve();
    expect(view!.state.doc.toString()).toContain("Alpha \\| beta");
  });

  it("buffers IME composition and commits it once at compositionend", async () => {
    const source = "| A | B |\n| --- | --- |\n| x | y |\n\noutside";
    const updates: ViewUpdate[] = [];
    const parent = await createTableView(source, source.length, [
      EditorView.updateListener.of((update) => {
        if (update.docChanged) updates.push(update);
      }),
    ]);
    const input = await activateCell(parent, 1, 0);
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "中文";
    input.dispatchEvent(
      new InputEvent("input", { bubbles: true, data: "中文", isComposing: true }),
    );
    expect(view!.state.doc.toString()).toBe(source);

    input.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中文" }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(view!.state.doc.toString()).toContain("| 中文 | y |");
    expect(updates).toHaveLength(1);
  });

  it("uses Tab navigation and adds a row after the final cell", async () => {
    const source = "| A | B |\n| --- | --- |\n| x | y |\n\noutside";
    const parent = await createTableView(source);
    const first = await activateCell(parent, 0, 0);
    press(first, "Tab");
    const second = await vi.waitFor(() => {
      const value = parent.querySelector<HTMLInputElement>("input[data-row-index='0'][data-column-index='1']");
      expect(value).not.toBeNull();
      return value!;
    });
    await vi.waitFor(() => expect(document.activeElement).toBe(second));
    press(second, "Tab", { shiftKey: true });
    await vi.waitFor(() => expect(parent.querySelector("input[data-row-index='0'][data-column-index='0']")).not.toBeNull());

    const last = await activateCell(parent, 1, 1);
    press(last, "Tab");
    await vi.waitFor(() => {
      expect(
        parent.querySelector("input[data-row-index='2'][data-column-index='0']"),
      ).not.toBeNull();
    });
    expect(parseMarkdownTable(view!.state.doc.sliceString(0, view!.state.doc.toString().indexOf("\n\n"))).rows)
      .toHaveLength(3);
  });

  it("shows icon-only table actions with the six requested menu items after activation", async () => {
    const source = "| A | B |\n| --- | --- |\n| x | y |\n\noutside";
    const parent = await createTableView(source);
    expect(parent.querySelector(".cm-md-table-actions")).toBeNull();
    await activateCell(parent, 0, 0);
    const adjust = parent.querySelector<HTMLButtonElement>(".cm-md-table-adjust-button")!;
    const remove = parent.querySelector<HTMLButtonElement>(".cm-md-table-delete-button")!;
    expect(adjust.textContent).toBe("");
    expect(remove.textContent).toBe("");
    expect(adjust.querySelector("svg")).not.toBeNull();
    expect(remove.querySelector("svg")).not.toBeNull();

    adjust.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }),
    );
    const labels = [...parent.querySelectorAll<HTMLButtonElement>(".cm-md-table-adjust-menu button")]
      .map((button) => button.textContent);
    expect(labels).toEqual([
      "上方插入行",
      "下方插入行",
      "左侧插入列",
      "右侧插入列",
      "删除当前行",
      "删除当前列",
    ]);
    expect(adjust.getAttribute("aria-expanded")).toBe("true");
  });

  it("renders inactive cell Markdown and deletes the whole table in one undoable change", async () => {
    const source = "| **A** | [link](https://example.com) |\n| --- | --- |\n| `x` | ~~y~~ |\n\noutside";
    const parent = await createTableView(source);
    expect(parent.querySelector(".cm-md-table-cell-rendered strong")?.textContent).toBe("A");
    expect(parent.querySelector(".cm-md-table-cell-rendered a")?.textContent).toBe("link");
    expect(parent.querySelector(".cm-md-table-cell-rendered code")?.textContent).toBe("x");
    expect(parent.querySelector(".cm-md-table-cell-rendered s")?.textContent).toBe("y");

    await activateCell(parent, 1, 0);
    const remove = parent.querySelector<HTMLButtonElement>(".cm-md-table-delete-button")!;
    remove.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }));
    expect(view!.state.doc.toString()).toBe("\n\noutside");
    expect(undo(view!)).toBe(true);
    expect(view!.state.doc.toString()).toBe(source);
  });
});

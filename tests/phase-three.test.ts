// @vitest-environment jsdom

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdownProfile } from "../src/editor/markdown-profile";
import { typoraMode } from "../src/editor/typora-mode";
import {
  parseMarkdownTable,
  serializeMarkdownTable,
  transformMarkdownTable,
} from "../src/editor/typora-mode/widgets/table";
import { sanitizeHtmlBlock } from "../src/editor/typora-mode/widgets/html";
import { buildFootnoteIndex } from "../src/editor/typora-mode/footnotes";
import type { OutlineSnapshot } from "../src/editor/typora-mode/outline";
import { outlineCallbackFacet } from "../src/editor/typora-mode/outline";

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.replaceChildren();
});

async function createTestView(source: string, cursor = source.length) {
  const parent = document.createElement("div");
  document.body.append(parent);
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc: source,
      selection: { anchor: cursor },
      extensions: [markdownProfile, typoraMode()],
    }),
  });
  await Promise.resolve();
  return parent;
}

describe("phase three markdown features", () => {
  it("parses escaped pipes, empty cells and alignment in Markdown tables", () => {
    const table = parseMarkdownTable("| A \\| B |  |\r\n| :--- | ---: |\r\n| x | y |");

    expect(table.lineEnding).toBe("\r\n");
    expect(table.rows[0][0].text).toBe("A | B");
    expect(table.rows[0][1].raw).toBe("");
    expect(table.alignments).toEqual(["left", "right"]);

    expect(serializeMarkdownTable(table)).toContain("| A \\| B |");
    const insertedColumn = parseMarkdownTable(
      transformMarkdownTable("| A | B |\n| --- | --- |\n| x | y |", "add-column", 0, 0),
    );
    expect(insertedColumn.rows[0].map((cell) => cell.raw.trim())).toEqual(["A", "", "B"]);
  });

  it("renders inactive tables and uses transactions for toolbar edits", async () => {
    const source = "| A | B |\n| --- | --- |\n| x | y |\n\noutside";
    const parent = await createTestView(source, source.length);

    expect(parent.querySelector(".cm-md-table-widget")).not.toBeNull();
    const cell = parent.querySelector<HTMLButtonElement>("tbody .cm-md-table-cell-rendered")!;
    cell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }));
    await Promise.resolve();
    const addRow = parent.querySelector<HTMLButtonElement>("[data-table-action='insert-row-below']");
    addRow!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }));
    await Promise.resolve();

    const updated = parseMarkdownTable(view!.state.doc.sliceString(0, view!.state.doc.toString().indexOf("\n\n")));
    expect(updated.rows.map((row) => row.map((cell) => cell.raw.trim()))).toEqual([
      ["A", "B"],
      ["x", "y"],
      ["", ""],
    ]);
  });

  it("keeps ordinary cell editing visual with only the six compact table actions", async () => {
    const source = "| A | B |\n| --- | --- |\n| x | y |\n\noutside";
    const parent = await createTestView(source, source.length);
    const rendered = parent.querySelector<HTMLButtonElement>("tbody .cm-md-table-cell-rendered");
    expect(rendered).not.toBeNull();
    rendered!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }));
    await Promise.resolve();
    const input = parent.querySelector<HTMLInputElement>("tbody input[data-table-cell]");
    expect(input).not.toBeNull();
    expect(parent.querySelector(".cm-md-table-widget")).not.toBeNull();
    expect(parent.querySelector(".cm-md-table-source-line")).toBeNull();
    expect(parent.querySelector(".cm-md-table-source-button")).toBeNull();
    expect(parent.querySelectorAll(".cm-md-table-adjust-menu button")).toHaveLength(6);
  });

  it("reveals Mermaid source at the cursor and previews it when inactive", async () => {
    const source = "```mermaid\ngraph TD\nA-->B\n```\n\noutside";
    const parent = await createTestView(source, source.length);
    expect(parent.querySelector(".cm-md-mermaid-widget")).not.toBeNull();
    expect(parent.querySelector(".cm-md-code-line")).toBeNull();

    view!.dispatch({ selection: { anchor: source.indexOf("graph") } });
    await Promise.resolve();
    expect(parent.querySelector(".cm-md-mermaid-widget")).toBeNull();
    expect(parent.querySelector(".cm-md-code-line")).not.toBeNull();
  });

  it("sanitizes HTML blocks before previewing", async () => {
    const html = '<div onclick="bad()"><script>bad()</script><a href="javascript:bad()">x</a><iframe src="x"></iframe></div>';
    const sanitized = sanitizeHtmlBlock(html);

    expect(sanitized).not.toContain("script");
    expect(sanitized).not.toContain("onclick");
    expect(sanitized).not.toContain("javascript:");
    expect(sanitized).not.toContain("iframe");

    const source = `${html}\n\noutside`;
    const parent = await createTestView(source);
    const widget = parent.querySelector<HTMLElement>(".cm-md-html-widget");
    expect(widget).not.toBeNull();
    expect(widget?.shadowRoot?.querySelector(".root")).not.toBeNull();

    widget!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }),
    );
    expect(parent.querySelector(".cm-md-html-widget")).toBeNull();
    await Promise.resolve();
    expect(parent.querySelector(".cm-md-html-source-line")).not.toBeNull();

    const textFrom = html.indexOf(">x<") + 1;
    view!.dispatch({
      changes: { from: textFrom, to: textFrom + 1, insert: "edited" },
      userEvent: "input.type",
    });
    view!.dispatch({ selection: { anchor: view!.state.doc.length } });
    await Promise.resolve();
    expect(
      parent.querySelector<HTMLElement>(".cm-md-html-widget")?.shadowRoot
        ?.querySelector(".root")?.textContent,
    ).toContain("edited");
  });

  it("indexes footnote references, missing definitions and duplicates", () => {
    const state = EditorState.create({
      doc: "正文[^note] [^missing]\n\n[^note]: ok\n[^note]: duplicate",
      extensions: [markdownProfile],
    });
    const index = buildFootnoteIndex(state);

    expect(index.refs.map((entry) => entry.label)).toEqual(["note", "missing"]);
    expect(index.defs).toHaveLength(2);
    expect(index.duplicateKeys.has("note")).toBe(true);
  });

  it("emits outline snapshots without storing Markdown text", async () => {
    const snapshots: OutlineSnapshot[] = [];
    const parent = document.createElement("div");
    document.body.append(parent);
    view = new EditorView({
      parent,
      state: EditorState.create({
        doc: "# One\n\n## Two\n\ntext",
        extensions: [
          markdownProfile,
          outlineCallbackFacet.of((snapshot) => snapshots.push(snapshot)),
          typoraMode(),
        ],
      }),
    });
    await vi.waitFor(() => {
      expect(snapshots.at(-1)?.items.map((item) => item.title)).toEqual(["One", "Two"]);
    });
  });
});

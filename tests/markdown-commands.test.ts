// @vitest-environment jsdom

import { undo } from "@codemirror/commands";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createEditor } from "../src/editor/core/create-editor";
import {
  changeHeadingLevel,
  insertBlock,
  insertTable,
  setHeading,
  toggleInline,
  toggleLinePrefix,
} from "../src/editor/markdown-commands";

const views: ReturnType<typeof createEditor>[] = [];

beforeAll(() => {
  if (!Range.prototype.getClientRects) Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(document: string) {
  const parent = window.document.createElement("div");
  window.document.body.append(parent);
  const view = createEditor({ parent, document, editorMode: "source" });
  views.push(view);
  return view;
}

describe("Markdown menu commands", () => {
  it("sets and promotes headings for all selected lines in one undo step", () => {
    const view = mount("one\ntwo");
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
    expect(setHeading(view, 3)).toBe(true);
    expect(view.state.doc.toString()).toBe("### one\n### two");
    expect(changeHeadingLevel(view, -1)).toBe(true);
    expect(view.state.doc.toString()).toBe("## one\n## two");
    undo(view);
    expect(view.state.doc.toString()).toBe("### one\n### two");
  });

  it("toggles inline formatting and keeps an empty caret inside the pair", () => {
    const view = mount("alpha");
    view.dispatch({ selection: { anchor: 0, head: 5 } });
    toggleInline(view, "**");
    expect(view.state.doc.toString()).toBe("**alpha**");
    toggleInline(view, "**");
    expect(view.state.doc.toString()).toBe("alpha");
    view.dispatch({ selection: { anchor: 5 } });
    toggleInline(view, "<u>", "</u>");
    expect(view.state.doc.toString()).toBe("alpha<u></u>");
    expect(view.state.selection.main.head).toBe(8);
  });

  it("toggles quote and task prefixes across selected lines", () => {
    const view = mount("first\nsecond");
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
    toggleLinePrefix(view, "quote");
    expect(view.state.doc.toString()).toBe("> first\n> second");
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
    toggleLinePrefix(view, "quote");
    expect(view.state.doc.toString()).toBe("first\nsecond");
    toggleLinePrefix(view, "task");
    expect(view.state.doc.toString()).toBe("- [ ] first\n- [ ] second");
  });

  it("inserts fenced blocks and bounded GFM tables", () => {
    const view = mount("code");
    view.dispatch({ selection: { anchor: 0, head: 4 } });
    insertBlock(view, "code");
    expect(view.state.doc.toString()).toBe("```\ncode\n```");
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    insertTable(view, 2, 2);
    expect(view.state.doc.toString()).toContain("| 列 1 | 列 2 |");
    expect(view.state.doc.toString()).toContain("|  |  |");
  });
});

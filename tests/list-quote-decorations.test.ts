// @vitest-environment jsdom

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { markdownProfile } from "../src/editor/markdown-profile";
import { typoraMode } from "../src/editor/typora-mode";

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.replaceChildren();
});

async function createTestView(documentText: string, cursor = documentText.length) {
  const parent = document.createElement("div");
  document.body.append(parent);
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc: documentText,
      selection: { anchor: cursor },
      extensions: [markdownProfile, typoraMode()],
    }),
  });
  await Promise.resolve();
  return parent;
}

describe("list and quote decorations", () => {
  it("renders inactive Markdown markers as bullets, checkboxes and quote lines", async () => {
    const source = "- item\n- [ ] todo\n> quote\n\noutside";
    const parent = await createTestView(source);

    expect(parent.querySelector(".cm-md-list-marker-bullet")).not.toBeNull();
    expect(parent.querySelector(".cm-md-task-checkbox")).not.toBeNull();
    expect(parent.querySelector(".cm-md-quote-marker-hidden")).not.toBeNull();
    expect(parent.querySelector(".cm-md-quote-line")).not.toBeNull();
  });

  it("reveals task-list source when the cursor enters that item", async () => {
    const source = "- [ ] todo\n\noutside";
    const parent = await createTestView(source, source.indexOf("todo"));

    expect(parent.querySelector(".cm-md-task-marker-source")?.textContent).toBe(
      "[ ]",
    );
    expect(parent.querySelector(".cm-md-task-checkbox")).toBeNull();
  });

  it("toggles a task without moving the editor selection", async () => {
    const source = "- [ ] todo\n\noutside";
    const parent = await createTestView(source);
    const before = view!.state.selection.main.head;
    const checkbox = parent.querySelector<HTMLElement>(".cm-md-task-checkbox");
    expect(checkbox).not.toBeNull();

    checkbox!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }),
    );
    await Promise.resolve();

    expect(view!.state.doc.toString()).toBe("- [x] todo\n\noutside");
    expect(view!.state.selection.main.head).toBe(before);
  });
});

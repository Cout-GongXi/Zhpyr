// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ViewUpdate } from "@codemirror/view";
import { redo, undo } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import {
  CODE_LANGUAGES,
  atomicDocumentIndex,
  atomicTransactionOrigin,
  insertImagePaths,
  languageSuggestions,
  parseAlignment,
  sanitizeHtmlBlock,
  serializeTable,
  type AtomicOutlineSnapshot,
} from "@zphyr/atomic-editor";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createEditor, type CreateEditorOptions } from "../../src/editor/core/create-editor";
import { autoCloseCodeFenceInput } from "../../packages/atomic-editor/src/edit-helpers";

const views: ReturnType<typeof createEditor>[] = [];

beforeAll(() => {
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  }
  if (!globalThis.requestAnimationFrame) {
    globalThis.requestAnimationFrame = (callback) =>
      window.setTimeout(() => callback(performance.now()), 0);
    globalThis.cancelAnimationFrame = (id) => window.clearTimeout(id);
  }
});

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(
  document: string,
  options: Partial<Omit<CreateEditorOptions, "parent" | "document">> = {},
) {
  const parent = window.document.createElement("div");
  window.document.body.append(parent);
  const view = createEditor({ parent, document, ...options });
  views.push(view);
  return view;
}

function dispatchClipboard(
  view: ReturnType<typeof createEditor>,
  type: "copy" | "paste",
  initial: Record<string, string> = {},
  target: HTMLElement = view.contentDOM,
) {
  const values = new Map(Object.entries(initial));
  const clipboardData = {
    files: [] as File[],
    get types() { return Array.from(values.keys()); },
    getData(mime: string) { return values.get(mime) ?? ""; },
    setData(mime: string, value: string) { values.set(mime, value); },
  };
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  target.dispatchEvent(event);
  return { event, values };
}

describe("Zphyr Atomic editor contracts", () => {
  it("copies raw Markdown MIME and prefers it over plain text when pasting", () => {
    const source = "Before **bold** and [link](https://example.com) after";
    const selected = "**bold** and [link](https://example.com)";
    const updates: ViewUpdate[] = [];
    const view = mount(source, { onDocumentChange: (update) => updates.push(update) });
    const from = source.indexOf(selected);
    view.dispatch({ selection: { anchor: from, head: from + selected.length } });

    const copied = dispatchClipboard(view, "copy");
    expect(copied.event.defaultPrevented).toBe(true);
    expect(copied.values.get("text/plain")).toBe(selected);
    expect(copied.values.get("text/markdown")).toBe(selected);
    expect(copied.values.get("text/x-markdown")).toBe(selected);

    view.dispatch({ selection: { anchor: 0, head: 6 } });
    const pasted = dispatchClipboard(view, "paste", {
      "text/plain": "plain fallback",
      "text/markdown": "## Markdown heading\n\n- one\n- two",
    });
    expect(pasted.event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe(
      "## Markdown heading\n\n- one\n- two **bold** and [link](https://example.com) after",
    );
    expect(updates).toHaveLength(1);
    expect(updates[0].transactions).toHaveLength(1);
    expect(updates[0].transactions[0].annotation(atomicTransactionOrigin)).toBe("user");

    view.dispatch({ selection: { anchor: view.state.doc.length } });
    dispatchClipboard(view, "paste", { "text/x-markdown": "\n\n`compatible`" });
    expect(view.state.doc.toString()).toMatch(/\n\n`compatible`$/);
  });

  it("does not reinterpret ordinary plain text as a Markdown MIME payload", () => {
    const view = mount("unchanged");
    dispatchClipboard(view, "paste", { "text/plain": "plain text" });

    expect(view.state.doc.toString()).toBe("plain textunchanged");
  });

  it("converts semantic clipboard HTML to Markdown when no Markdown MIME is exposed", () => {
    const view = mount("replace me");
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
    const pasted = dispatchClipboard(view, "paste", {
      "text/plain": "Heading\nBold and link",
      "text/html": '<h2>Heading</h2><p><strong>Bold</strong> and <a href="https://example.com">link</a></p><ul><li>one</li><li>two</li></ul>',
    });

    expect(pasted.event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("## Heading\n\n**Bold** and [link](https://example.com)\n\n- one\n- two");
  });

  it("renders math, Mermaid, and sanitized HTML inside Atomic without changing Markdown", async () => {
    const source = [
      "Inline math $E = mc^2$ remains Markdown.",
      "",
      "$$",
      "\\int_0^1 x^2 dx",
      "$$",
      "",
      "```mermaid",
      "graph LR; A --> B",
      "```",
      "",
      '<div onclick="alert(1)" style="position:fixed"><script>bad()</script><strong>Safe HTML</strong><a href="https://example.com">link</a></div>',
    ].join("\n");
    const openExternal = vi.fn();
    const view = mount(source, { platformServices: { openExternal } });

    expect(view.dom.querySelector(".cm-atomic-math-inline")).not.toBeNull();
    expect(view.dom.querySelector(".cm-atomic-math-block")).not.toBeNull();
    expect(view.dom.querySelector(".cm-atomic-mermaid")).not.toBeNull();
    const html = view.dom.querySelector<HTMLElement>(".cm-atomic-html");
    expect(html?.shadowRoot?.querySelector("strong")?.textContent).toBe("Safe HTML");
    expect(html?.shadowRoot?.querySelector("script")).toBeNull();
    expect(html?.shadowRoot?.querySelector("[onclick]")).toBeNull();
    expect(html?.shadowRoot?.querySelector("[style]")).toBeNull();

    const anchor = html?.shadowRoot?.querySelector<HTMLAnchorElement>("a");
    expect(anchor?.getAttribute("href")).toBe("https://example.com");
    anchor?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(openExternal).toHaveBeenCalledWith("https://example.com");
    await vi.waitFor(() => {
      expect(view.dom.querySelector(".cm-atomic-math-inline .katex")).not.toBeNull();
    });
    expect(view.state.doc.toString()).toBe(source);
  });

  it("reveals a rich block source on pointer activation and keeps source mode raw", () => {
    const source = "```mermaid\ngraph TD; A --> B\n```\n\nAfter";
    const view = mount(source);
    const widget = view.dom.querySelector<HTMLElement>(".cm-atomic-mermaid");
    expect(widget).not.toBeNull();
    widget!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    expect(view.state.selection.main.head).toBe(0);
    expect(view.dom.querySelector(".cm-atomic-mermaid")).toBeNull();
    expect(view.dom.querySelector(".cm-atomic-mermaid-source")).not.toBeNull();
    expect(view.state.doc.toString()).toBe(source);

    const sourceView = mount(source, { editorMode: "source" });
    expect(sourceView.dom.querySelector(".cm-atomic-mermaid")).toBeNull();
    expect(sourceView.state.doc.toString()).toBe(source);
  });

  it("defers block math and Mermaid rendering in large documents until explicit activation", () => {
    const fence = "```mermaid\ngraph LR; A --> B\n```\n\n";
    const source = "$$\nE = mc^2\n$$\n\n" + fence + "large document text ".repeat(30_000);
    const view = mount(source);
    const deferredMath = view.dom.querySelector<HTMLElement>(".cm-atomic-math-block.is-deferred");
    const deferred = view.dom.querySelector<HTMLElement>(".cm-atomic-mermaid.is-deferred");
    expect(deferredMath).not.toBeNull();
    expect(deferredMath?.textContent).toContain("Render formula");
    expect(deferred).not.toBeNull();
    expect(deferred?.textContent).toContain("Render diagram");
    expect(view.state.doc.toString()).toBe(source);
  });

  it("removes active HTML and unsafe URLs before assigning preview HTML", () => {
    const sanitized = sanitizeHtmlBlock(
      '<style>body{display:none}</style><iframe src="https://evil.invalid"></iframe>' +
      '<form><input autofocus></form><a href="javascript:alert(1)">bad</a>' +
      '<p data-x="1" style="color:red;width:120px;position:fixed;background-image:url(https://evil.invalid/x)">ok</p>',
    );
    const template = document.createElement("template");
    template.innerHTML = sanitized;
    expect(template.content.querySelector("style, iframe, form, input")).toBeNull();
    expect(template.content.querySelector("a")?.hasAttribute("href")).toBe(false);
    expect(template.content.querySelector("[data-x]")).toBeNull();
    const paragraph = template.content.querySelector<HTMLElement>("p");
    expect(paragraph?.textContent).toBe("ok");
    expect(paragraph?.style.color).toBe("red");
    expect(paragraph?.style.width).toBe("120px");
    expect(paragraph?.style.position).toBe("");
    expect(paragraph?.style.backgroundImage).toBe("");
  });

  it("renders README-style HTML without a card and resolves relative images", async () => {
    const source = '<p align="center"><img src="assets/icon.png" width="128" alt="Zphyr icon"></p>';
    const loadImage = vi.fn(async () => ({
      url: "data:image/png;base64,iVBORw0KGgo=",
      width: 256,
      height: 256,
    }));
    const resolveImage = vi.fn(() => "");
    const view = mount(source, {
      documentId: "readme",
      documentPath: "/project/README.md",
      platformServices: { resolveImage, loadImage },
    });
    const html = view.dom.querySelector<HTMLElement>(".cm-atomic-html")!;
    expect(html).not.toBeNull();
    expect(html.shadowRoot?.querySelector("p")?.getAttribute("align")).toBe("center");
    const image = html.shadowRoot?.querySelector<HTMLImageElement>("img");
    expect(image).not.toBeNull();
    await vi.waitFor(() => expect(resolveImage).toHaveBeenCalledOnce());
    expect(loadImage).toHaveBeenCalledOnce();
    expect(loadImage).toHaveBeenCalledWith("assets/icon.png", {
      documentId: "readme",
      documentPath: "/project/README.md",
    });
    await vi.waitFor(() => expect(image?.src).toContain("data:image/png"));
    expect(image?.width).toBe(128);
    expect(image?.height).toBe(256);
    expect(view.state.doc.toString()).toBe(source);
  });

  it("maintains an incremental outline and footnote index without indexing fenced code", () => {
    const source = [
      "# Top",
      "",
      "```md",
      "# Not an outline heading",
      "hidden[^inside]",
      "```",
      "",
      "   Child *title*",
      "   -------------",
      "",
      "- ordinary list item",
      "---",
      "",
      "Text[^note] and missing[^missing], but not `[^code]` or \\[^escaped].",
      "",
      "[^note]: Definition",
      "[^note]: Duplicate",
    ].join("\n");
    const snapshots: AtomicOutlineSnapshot[] = [];
    const view = mount(source, {
      onOutlineChange(snapshot) {
        snapshots.push(snapshot);
      },
    });
    let index = atomicDocumentIndex(view.state);
    expect(index.outline.map((item) => [item.level, item.title])).toEqual([
      [1, "Top"],
      [2, "Child title"],
    ]);
    expect(index.footnoteReferences.map((entry) => entry.key)).toEqual(["note", "missing"]);
    expect(index.footnoteDefinitions).toHaveLength(2);
    expect(index.duplicateFootnoteKeys.has("note")).toBe(true);
    expect(snapshots.at(-1)?.items).toHaveLength(2);

    view.dispatch({ changes: { from: 0, insert: "preface\n" }, userEvent: "input.type" });
    index = atomicDocumentIndex(view.state);
    expect(index.outline.map((item) => item.from)).toEqual([
      "preface\n".length,
      source.indexOf("   Child *title*") + "preface\n".length,
    ]);
    expect(view.state.doc.toString()).toBe(`preface\n${source}`);
  });

  it("navigates between Atomic footnote widgets while preserving exact Markdown", () => {
    const source = "Paragraph[^note].\n\n[^note]: Footnote text";
    const view = mount(source);
    const reference = view.dom.querySelector<HTMLElement>(".cm-atomic-footnote-reference");
    expect(reference).not.toBeNull();
    reference!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    expect(view.state.selection.main.head).toBe(source.indexOf("[^note]:"));

    const definition = view.dom.querySelector<HTMLElement>(
      '[data-footnote-kind="definition"]',
    );
    expect(definition).not.toBeNull();
    definition!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    expect(view.state.selection.main.head).toBe(0);
    expect(view.state.doc.toString()).toBe(source);
  });

  it("keeps Markdown byte-for-byte as the only editable document", () => {
    const source = [
      "# 标题",
      "",
      "**粗体**、*斜体*、[链接](https://example.com) 与 Emoji 🎉",
      "",
      "- [ ] task",
      "",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
    ].join("\n");
    const view = mount(source);
    expect(view.state.doc.toString()).toBe(source);
    expect(view.dom.classList.contains("cm-atomic-live-preview")).toBe(true);
  });

  it("round-trips all GFM table alignments", () => {
    expect([":---", ":---:", "---:", "---"].map(parseAlignment)).toEqual([
      "left", "center", "right", "default",
    ]);
    expect(serializeTable({
      header: ["Left", "Center", "Right", "Default"],
      rows: [["a", "b", "c", "d"]],
      alignments: ["left", "center", "right", "default"],
    })).toBe([
      "| Left | Center | Right | Default |",
      "| :--- | :---: | ---: | --- |",
      "| a | b | c | d |",
    ].join("\n"));
  });

  it("aligns the focused table column and deletes through Markdown transactions", () => {
    const source = "Before\n\n| A | B |\n| :--- | ---: |\n| one | two |\n\nAfter";
    const view = mount(source);
    const table = view.dom.querySelector<HTMLElement>(".cm-atomic-table")!;
    const secondCell = table.querySelectorAll<HTMLElement>("tbody .cm-atomic-table-cell-source")[1];
    secondCell.focus();
    secondCell.dispatchEvent(new FocusEvent("focus"));
    table.querySelector<HTMLButtonElement>('[aria-label="当前列居中"]')!.click();
    expect(view.state.doc.toString()).toContain("| :--- | :---: |");

    view.dom.querySelector<HTMLButtonElement>('[aria-label="删除当前表格"]')!.click();
    expect(view.state.doc.toString()).toBe("Before\n\nAfter");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toContain("| one | two |");
  });

  it("renders and edits CommonMark code spans inside table cells", () => {
    const source = "| Command | Value |\n| --- | --- |\n| `npm run build` | ``a ` b`` and `x\\|y` |";
    const view = mount(source);
    const cells = view.dom.querySelectorAll<HTMLElement>("tbody .cm-atomic-table-cell-source");
    expect(cells[0]?.querySelector(".cm-atomic-inline-code")?.textContent).toBe("npm run build");
    expect(Array.from(cells[1]?.querySelectorAll(".cm-atomic-inline-code") ?? [])
      .map((node) => node.textContent)).toEqual(["a ` b", "x|y"]);
    const codeWrap = cells[0]?.querySelector<HTMLElement>(".cm-atomic-code-wrap")!;
    const codeText = codeWrap.querySelector<HTMLElement>(".cm-atomic-inline-code")!.firstChild!;
    const range = document.createRange();
    range.setStart(codeText, 1);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    cells[0]!.dispatchEvent(new FocusEvent("focus"));
    cells[0]!.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
    expect(codeWrap.classList.contains("active")).toBe(true);
    expect(cells[0]?.textContent).toBe("`npm run build`");
    expect(view.state.doc.toString()).toBe(source);
  });

  it("prefers Markdown MIME when pasting into a table cell", () => {
    const view = mount("| Value |\n| --- |\n| old |");
    const cell = view.dom.querySelector<HTMLElement>(
      "tbody .cm-atomic-table-cell-source",
    )!;
    cell.focus();
    const range = document.createRange();
    range.selectNodeContents(cell);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);

    dispatchClipboard(view, "paste", {
      "text/plain": "plain fallback",
      "text/markdown": "**bold** and `code`",
    }, cell);

    expect(view.state.doc.toString()).toContain("| **bold** and `code` |");
    const updatedCell = view.dom.querySelector<HTMLElement>(
      "tbody .cm-atomic-table-cell-source",
    )!;
    expect(updatedCell.querySelector(".cm-atomic-strong")?.textContent).toBe("bold");
    expect(updatedCell.querySelector(".cm-atomic-inline-code")?.textContent).toBe("code");
  });

  it("resizes the table with a confirmed 10 by 10 accessible grid", async () => {
    const confirmAction = vi.fn(async () => true);
    const view = mount("| A | B |\n| --- | --- |\n| one | two |", {
      platformServices: { confirmAction },
    });
    const table = view.dom.querySelector<HTMLElement>(".cm-atomic-table")!;
    expect(table.querySelectorAll(".cm-atomic-table-grid-cell")).toHaveLength(0);
    table.querySelector<HTMLButtonElement>('[aria-label="调整表格尺寸"]')!.click();
    expect(table.querySelectorAll(".cm-atomic-table-grid-cell")).toHaveLength(100);
    const target = table.querySelector<HTMLButtonElement>('[aria-label="3 列 4 行"]')!;
    target.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
    expect(table.querySelector(".cm-atomic-table-grid-label")?.textContent).toBe("3 × 4");
    target.click();
    await vi.waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
    await vi.waitFor(() => {
      expect(view.state.doc.toString().split("\n")).toHaveLength(5);
      expect(view.state.doc.toString().split("\n")[0]).toBe("| A | B |  |");
    });
  });

  it("offers code language completion, preserves info suffix, and copies only code", async () => {
    expect(CODE_LANGUAGES.length).toBeGreaterThan(140);
    expect(languageSuggestions("J").map((item) => item.value)).toEqual(
      expect.arrayContaining(["java", "javascript", "json"]),
    );
    expect(languageSuggestions("env").map((item) => item.value)).toContain("env");
    const writeText = vi.fn(async () => undefined);
    const view = mount("```js meta\nconst answer = 42;\n```", { platformServices: { writeText } });
    const input = view.dom.querySelector<HTMLInputElement>(".cm-atomic-code-language")!;
    expect(input.value).toBe("js");
    input.focus();
    input.value = "J";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    const labels = Array.from(view.dom.querySelectorAll(".cm-atomic-code-suggestion"))
      .map((node) => node.textContent);
    expect(labels).toEqual(expect.arrayContaining(["Java", "JavaScript", "JSON"]));
    Array.from(view.dom.querySelectorAll<HTMLButtonElement>(".cm-atomic-code-suggestion"))
      .find((button) => button.textContent === "JavaScript")!.click();
    expect(view.state.doc.toString()).toContain("```javascript meta");

    const copy = view.dom.querySelector<HTMLButtonElement>('[aria-label="复制代码"]')!;
    copy.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("const answer = 42;"));
    expect(copy.classList.contains("is-copied")).toBe(true);
  });

  it("keeps an adjacent empty fence editable until Enter creates the code body", () => {
    const view = mount("");
    view.focus();
    view.dispatch({ changes: { from: 0, insert: "``" }, selection: { anchor: 2 } });
    expect(autoCloseCodeFenceInput(view, 2, 2, "`")).toBe(true);
    expect(view.state.doc.toString()).toBe("```\n```");
    view.dispatch({ changes: { from: 3, insert: "java" }, selection: { anchor: 7 } });

    expect(view.state.doc.toString()).toBe("```java\n```");
    expect(view.dom.querySelector(".cm-atomic-code-header")).toBeNull();
    expect(view.contentDOM.textContent).toContain("```java");

    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    view.contentDOM.dispatchEvent(enter);

    expect(enter.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("```java\n\n```");
    expect(view.dom.querySelector<HTMLInputElement>(".cm-atomic-code-language")?.value)
      .toBe("java");
    expect(view.dom.querySelector('[aria-label="复制代码"]')).not.toBeNull();
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("");
  });

  it("does not silently render or mutate an adjacent empty fence on load", () => {
    const source = "```typescript\n```";
    const view = mount(source);
    expect(view.state.doc.toString()).toBe(source);
    expect(view.dom.querySelector(".cm-atomic-code-header")).toBeNull();
    expect(view.contentDOM.textContent).toContain("```typescript");
  });

  it("loads fenced-code grammars through CodeMirror language descriptions", async () => {
    const source = [
      "```javascript",
      "const answer = () => 42;",
      "```",
    ].join("\n");
    const view = mount(source);
    const keywordPosition = source.indexOf("const") + 1;

    await vi.waitFor(() => {
      const inner = syntaxTree(view.state).resolveInner(keywordPosition, 1);
      expect(inner.name).not.toBe("CodeText");
      expect(inner.parent?.name).toMatch(/VariableDeclaration|Script/);
    });
    expect(view.dom.querySelectorAll(".cm-atomic-fenced-code span").length)
      .toBeGreaterThan(0);
  });

  it("protects the hidden fence language from Backspace at the first code line", () => {
    const source = "```bash\nsudo systemctl status docker\n```";
    const view = mount(source);
    const bodyStart = source.indexOf("sudo");
    view.focus();
    view.dispatch({ selection: { anchor: bodyStart } });

    const event = new KeyboardEvent("keydown", {
      key: "Backspace",
      bubbles: true,
      cancelable: true,
    });
    view.contentDOM.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe(source);
    expect(view.dom.querySelector<HTMLInputElement>(".cm-atomic-code-language")?.value)
      .toBe("bash");
  });

  it("uses native text selection in preview and rectangle selection only in source mode", () => {
    const source = "```text\nfirst line\nsecond line\n```";
    const view = mount(source);
    view.dispatch({ selection: { anchor: 0, head: source.length } });
    expect(view.dom.querySelector(".cm-selectionLayer")).toBeNull();
    expect(readFileSync(resolve("src/editor/core/create-editor.ts"), "utf8"))
      .not.toContain("drawSelection(),");
    expect(readFileSync(resolve("packages/atomic-editor/src/zphyr-editor.ts"), "utf8"))
      .toContain("drawSelection(),");
  });

  it("leaves Mermaid exclusively under the rich preview extension", () => {
    const view = mount("```mermaid\ngraph LR; A --> B\n```");
    expect(view.dom.querySelector(".cm-atomic-mermaid")).not.toBeNull();
    expect(view.dom.querySelector(".cm-atomic-code-header")).toBeNull();
  });

  it("commits table typing as a single-row Markdown patch", () => {
    const source = [
      "| A | B |",
      "| --- | --- |",
      "| one | two |",
      "| three | four |",
    ].join("\n");
    const updates: ViewUpdate[] = [];
    const view = mount(source, {
      onDocumentChange(update) {
        updates.push(update);
      },
    });
    const rows = view.dom.querySelectorAll<HTMLElement>(".cm-atomic-table tbody tr");
    const cellSource = rows[0]?.querySelector<HTMLElement>(".cm-atomic-table-cell-source");
    expect(cellSource).not.toBeNull();
    cellSource!.textContent = "changed";
    cellSource!.dispatchEvent(new InputEvent("input", { bubbles: true }));

    expect(view.state.doc.toString()).toContain("| changed | two |");
    const transaction = updates.at(-1)?.transactions.at(-1);
    expect(transaction?.annotation(atomicTransactionOrigin)).toBe("table");
    const changes: Array<{ from: number; to: number }> = [];
    transaction?.changes.iterChanges((from, to) => changes.push({ from, to }));
    expect(changes).toHaveLength(1);
    expect(changes[0].to - changes[0].from).toBe("| one | two |".length);
  });

  it("does not rebuild or commit a table cell during IME composition", () => {
    const source = "| A |\n| --- |\n| old |";
    const view = mount(source);
    const cellSource = view.dom.querySelector<HTMLElement>(
      ".cm-atomic-table tbody .cm-atomic-table-cell-source",
    );
    expect(cellSource).not.toBeNull();
    cellSource!.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    cellSource!.textContent = "中文";
    cellSource!.dispatchEvent(
      new InputEvent("input", { bubbles: true, isComposing: true }),
    );
    expect(view.state.doc.toString()).toBe(source);
    cellSource!.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    expect(view.state.doc.toString()).toContain("| 中文 |");
  });

  it("passes document identity to the platform local-image loader", async () => {
    const loadImage = vi.fn(async () => ({
      url: "data:image/png;base64,iVBORw0KGgo=",
      width: 10,
      height: 10,
    }));
    const view = mount("![local](assets/local.png)", {
      documentId: "document-image",
      documentPath: "/notes/page.md",
      platformServices: {
        resolveImage: () => "",
        loadImage,
      },
    });
    await vi.waitFor(() => expect(loadImage).toHaveBeenCalledOnce());
    expect(loadImage).toHaveBeenCalledWith("assets/local.png", {
      documentId: "document-image",
      documentPath: "/notes/page.md",
    });
    expect(view.state.doc.toString()).toBe("![local](assets/local.png)");
  });

  it("imports image paths through Atomic and follows Markdown undo/redo with file history", async () => {
    const importImagePath = vi.fn(async () => ({
      operationId: "asset-1",
      markdownPath: "assets/picture.png",
    }));
    const undoAssetOperation = vi.fn(async () => undefined);
    const redoAssetOperation = vi.fn(async () => undefined);
    const view = mount("Before", {
      documentId: "document-image-import",
      documentPath: "/notes/page.md",
      platformServices: { importImagePath, undoAssetOperation, redoAssetOperation },
    });
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    expect(await insertImagePaths(view, ["/tmp/Picture One.png"])).toBe(true);
    expect(importImagePath).toHaveBeenCalledWith("/tmp/Picture One.png", {
      documentId: "document-image-import",
      documentPath: "/notes/page.md",
    });
    expect(view.state.doc.toString()).toBe("Before\n\n![Picture One](assets/picture.png)");

    expect(undo(view)).toBe(true);
    await vi.waitFor(() => expect(undoAssetOperation).toHaveBeenCalledWith("asset-1"));
    expect(view.state.doc.toString()).toBe("Before");
    expect(redo(view)).toBe(true);
    await vi.waitFor(() => expect(redoAssetOperation).toHaveBeenCalledWith("asset-1"));
    expect(view.state.doc.toString()).toBe("Before\n\n![Picture One](assets/picture.png)");
  });

  it("rolls back imported files when a multi-image import fails before the Markdown transaction", async () => {
    const importImagePath = vi.fn()
      .mockResolvedValueOnce({ operationId: "asset-rollback", markdownPath: "assets/one.png" })
      .mockRejectedValueOnce(new Error("unsupported image"));
    const undoAssetOperation = vi.fn(async () => undefined);
    const reportError = vi.fn();
    const view = mount("unchanged", {
      documentId: "document-image-rollback",
      documentPath: "/notes/page.md",
      platformServices: { importImagePath, undoAssetOperation, reportError },
    });

    expect(await insertImagePaths(view, ["/tmp/one.png", "/tmp/two.svg"])).toBe(false);
    expect(undoAssetOperation).toHaveBeenCalledWith("asset-rollback");
    expect(reportError).toHaveBeenCalledWith("unsupported image");
    expect(view.state.doc.toString()).toBe("unchanged");
  });

  it("scales an image through Atomic's internal menu and writes Markdown-compatible HTML", async () => {
    const view = mount("![remote](https://example.com/image.png)");
    const image = view.dom.querySelector<HTMLElement>(".cm-atomic-image");
    expect(image).not.toBeNull();
    image!.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 12, clientY: 12 }),
    );
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".cm-atomic-image-menu button"),
    );
    buttons.find((button) => button.textContent === "75%")?.click();
    await Promise.resolve();
    expect(view.state.doc.toString()).toBe(
      '<img src="https://example.com/image.png" alt="remote" style="zoom: 75%">',
    );
    expect(view.dom.querySelector<HTMLImageElement>(".cm-atomic-image img")?.style.zoom)
      .toBe("0.75");
    expect(view.dom.querySelector(".cm-atomic-image")).not.toBeNull();

    const scaledImage = view.dom.querySelector<HTMLElement>(".cm-atomic-image");
    scaledImage?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    expect(view.state.selection.main.head).toBe(0);
    expect(view.dom.querySelector(".cm-line")?.textContent).toContain("<img");
  });

  it("applies local HTML image zoom through intrinsic dimensions", async () => {
    const source = '<img src="00_开发环境搭建.assets/image.png" alt="计算机属性" style="zoom: 50%">';
    const loadImage = vi.fn(async () => ({
      url: "data:image/png;base64,iVBORw0KGgo=",
      width: 800,
      height: 400,
    }));
    const view = mount(source, {
      documentId: "scaled-local-image",
      documentPath: "/notes/page.md",
      platformServices: { resolveImage: () => "", loadImage },
    });

    const image = view.dom.querySelector<HTMLImageElement>(".cm-atomic-image img")!;
    await vi.waitFor(() => expect(image.src).toContain("data:image/png"));
    expect(loadImage).toHaveBeenCalledWith("00_开发环境搭建.assets/image.png", {
      documentId: "scaled-local-image",
      documentPath: "/notes/page.md",
    });
    expect(image.width).toBe(400);
    expect(image.height).toBe(200);
    expect(image.style.zoom).toBe("1");
  });

  it("keeps secondary-click image menus from moving the selection into source", () => {
    const source = "Before\n\n![remote](https://example.com/image.png)\n\nAfter";
    const view = mount(source);
    view.dispatch({ selection: { anchor: 0 } });
    const image = view.dom.querySelector<HTMLElement>(".cm-atomic-image")!;

    image.dispatchEvent(new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 2,
    }));
    image.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
    }));

    expect(view.state.selection.main.head).toBe(0);
    expect(document.querySelector(".cm-atomic-image-menu")).not.toBeNull();
  });

  it("moves a remote image into assets from Atomic's own menu", async () => {
    const copyImageToAssets = vi.fn(async () => ({
      operationId: "asset-menu",
      markdownPath: "assets/remote.png",
    }));
    const undoAssetOperation = vi.fn(async () => undefined);
    const view = mount("![remote](https://example.com/image.png)", {
      documentId: "document-image-menu",
      documentPath: "/notes/page.md",
      platformServices: { copyImageToAssets, undoAssetOperation },
    });
    const image = view.dom.querySelector<HTMLElement>(".cm-atomic-image");
    image!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    const copy = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".cm-atomic-image-menu button"),
    ).find((button) => button.textContent === "复制到 assets");
    copy?.click();
    await vi.waitFor(() => {
      expect(view.state.doc.toString()).toBe("![remote](assets/remote.png)");
    });
    expect(copyImageToAssets).toHaveBeenCalledWith("https://example.com/image.png", {
      documentId: "document-image-menu",
      documentPath: "/notes/page.md",
    });
    expect(undo(view)).toBe(true);
    await vi.waitFor(() => expect(undoAssetOperation).toHaveBeenCalledWith("asset-menu"));
    expect(view.state.doc.toString()).toBe("![remote](https://example.com/image.png)");
  });

  it("keeps local input cost bounded on a multi-megabyte document", () => {
    const paragraph = "## Heading\n中文 mixed English 😀 **bold** [link](https://example.com)\n\n";
    const source = paragraph.repeat(30_000);
    const started = performance.now();
    const view = mount(source);
    const mountedIn = performance.now() - started;
    const samples: number[] = [];
    for (let index = 0; index < 20; index++) {
      const before = performance.now();
      view.dispatch({ changes: { from: index, insert: "x" }, userEvent: "input.type" });
      samples.push(performance.now() - before);
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)];
    expect(mountedIn).toBeLessThan(5_000);
    expect(p95).toBeLessThan(250);
  });
});

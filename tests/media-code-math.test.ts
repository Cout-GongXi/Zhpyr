// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  EditorSelection,
  EditorState,
  type Extension,
} from "@codemirror/state";
import { history, redo, undo } from "@codemirror/commands";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import {
  clearMocks,
  mockConvertFileSrc,
  mockIPC,
} from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdownProfile } from "../src/editor/markdown-profile";
import {
  setLayoutDecorations,
  typoraLayoutDecorationField,
  typoraMode,
} from "../src/editor/typora-mode";
import { editorPerformanceMetrics } from "../src/editor/performance/metrics";
import { forceActiveRangesEffect } from "../src/editor/typora-mode/active-range";
import {
  createTyporaDecorationRanges,
  pushReplaceDecoration,
} from "../src/editor/typora-mode/decorations/shared";
import {
  documentContextFacet,
  estimatedImageGeometry,
  estimatedImageHeight,
  resolveImageSource,
} from "../src/editor/typora-mode/widgets/image";
import {
  fitWidgetContent,
  requestWidgetMeasure,
  stableBlockHeight,
  WidgetGeometryRegistry,
  widgetGeometryKey,
  widgetGeometryRegistryFacet,
  type WidgetGeometryKeyParts,
} from "../src/editor/typora-mode/widgets/height-cache";

let view: EditorView | null = null;
let geometryRegistry = new WidgetGeometryRegistry("test-document");
const originalCreateObjectUrl = URL.createObjectURL;

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.replaceChildren();
  geometryRegistry.dispose();
  geometryRegistry = new WidgetGeometryRegistry("test-document");
  clearMocks();
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: originalCreateObjectUrl,
  });
});

async function createTestView(
  source: string,
  selection: number | { anchor: number; head?: number } = source.length,
  documentContext = { documentId: null, documentPath: null },
  extraExtensions: Extension = [],
) {
  const parent = document.createElement("div");
  document.body.append(parent);
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc: source,
      selection:
        typeof selection === "number" ? { anchor: selection } : selection,
      extensions: [
        markdownProfile,
        syntaxHighlighting(defaultHighlightStyle),
        documentContextFacet.of(documentContext),
        widgetGeometryRegistryFacet.of(geometryRegistry),
        typoraMode(),
        extraExtensions,
      ],
    }),
  });
  await Promise.resolve();
  return parent;
}

describe("code, image and math widgets", () => {
  it("locks a rich block's outer geometry while its content renders", () => {
    const element = document.createElement("div");
    stableBlockHeight(element, 180);

    expect(element.style.height).toBe("180px");
    expect(element.style.maxHeight).toBe("180px");
  });

  it("scales oversized rich content inside its stable outer geometry", () => {
    const element = document.createElement("div");
    const content = document.createElement("div");
    Object.defineProperties(element, {
      clientWidth: { value: 300 },
      clientHeight: { value: 150 },
    });
    Object.defineProperties(content, {
      scrollWidth: { value: 600 },
      offsetWidth: { value: 600 },
      scrollHeight: { value: 200 },
      offsetHeight: { value: 200 },
    });

    fitWidgetContent(element, content);

    expect(content.style.transform).toBe("scale(0.5)");
    expect(element.dataset.widgetScale).toBe("0.5");
  });

  it("registers replacements as display, atomic, and metadata ranges", () => {
    const ranges = createTyporaDecorationRanges();

    pushReplaceDecoration(ranges, "image", 2, 8, { inclusive: false });

    expect(ranges.display).toHaveLength(1);
    expect(ranges.atomic).toHaveLength(1);
    expect(ranges.atomic[0]).toBe(ranges.display[0]);
    expect(ranges.replacementRanges).toHaveLength(1);
    expect(ranges.replacementRanges[0]).toMatchObject({
      from: 2,
      to: 8,
      value: { kind: "image" },
    });
  });

  it("keeps block math replacement inside its syntax node", async () => {
    const source = "before\n\n$$\nx\n$$\n\nafter";
    await createTestView(source);
    const expectedFrom = source.indexOf("$$");
    const expectedTo = source.indexOf("$$", expectedFrom + 2) + 2;
    const atomicRanges: Array<{ from: number; to: number }> = [];

    for (const provideRanges of view!.state.facet(EditorView.atomicRanges)) {
      provideRanges(view!).between(0, source.length, (from, to) => {
        atomicRanges.push({ from, to });
      });
    }

    expect(atomicRanges).toContainEqual({
      from: expectedFrom,
      to: expectedTo,
    });
    expect(source.slice(expectedFrom, expectedTo)).toBe("$$\nx\n$$");
  });

  it("reveals replacements intersected by an initial multi-line selection", async () => {
    const source = "**start**\n\n![alt](https://example.com/image.png)\n\n[end](url)";
    const parent = await createTestView(source, {
      anchor: source.indexOf("start"),
      head: source.indexOf("end"),
    });

    expect(parent.querySelector(".cm-md-image-widget-active-preview")).not.toBeNull();
    expect(parent.querySelector(".cm-md-image-source")).not.toBeNull();
  });

  it("keeps crossed replacements inactive for a single-line selection", async () => {
    const source = "before ![alt](https://example.com/image.png) after";
    const parent = await createTestView(source, {
      anchor: 0,
      head: source.length,
    });

    expect(parent.querySelector(".cm-md-image-widget")).not.toBeNull();
    expect(parent.querySelector(".cm-md-image-source")).toBeNull();
  });

  it("renders only inactive syntax as viewport widgets", async () => {
    const source = [
      "`inline` ![pixel](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==) $x^2$",
      "",
      "```ts",
      "const value = 1",
      "```",
      "",
      "$$",
      "\\frac{a}{b}",
      "$$",
      "",
      "outside",
    ].join("\n");
    const parent = await createTestView(source);

    expect(parent.querySelector(".cm-md-marker-hidden")).not.toBeNull();
    expect(parent.querySelector(".cm-md-image-widget img")).not.toBeNull();
    expect(parent.querySelector(".cm-md-code-block-widget")).toBeNull();
    expect(parent.querySelector(".cm-md-code-line")?.textContent).toContain(
      "const value = 1",
    );
    expect(parent.querySelectorAll(".cm-md-math-widget")).toHaveLength(2);
    await vi.waitFor(() => {
      expect(parent.querySelectorAll(".katex").length).toBeGreaterThanOrEqual(2);
    });
  });

  it("edits a fenced code block directly without switching to raw fences", async () => {
    const source = "```ts\nconst value = 1\n```\n\noutside";
    const codePosition = source.indexOf("value");
    const parent = await createTestView(source, codePosition);
    expect(parent.querySelector(".cm-md-code-line")).not.toBeNull();
    expect(parent.querySelector(".cm-md-code-fence-line")).not.toBeNull();

    view!.dispatch({ changes: { from: codePosition, insert: "local" } });
    await Promise.resolve();

    expect(parent.querySelector(".cm-md-code-line")?.textContent).toContain(
      "const localvalue = 1",
    );
    expect(view!.state.doc.toString()).toContain("```ts\nconst localvalue = 1\n```");
  });

  it("applies Java highlighting inside the editable code surface", async () => {
    const source = "```java\npublic class Demo { private int value = 1; }\n```\n\noutside";
    const parent = await createTestView(source);

    expect(parent.querySelector(".cm-md-code-line")?.getAttribute("data-code-language")).toBe(
      "java",
    );
    await vi.waitFor(() => {
      const publicToken = [
        ...parent.querySelectorAll(".cm-md-code-line span"),
      ].find((token) => token.textContent === "public");
      expect(publicToken?.className).not.toBe("");
    });
  });

  it("keeps raw fenced Markdown available for copying", async () => {
    const source = "```java\npublic class Demo {}\n```\n\noutside";
    await createTestView(source);
    view!.dispatch({ selection: { anchor: 0, head: source.length } });
    await Promise.resolve();

    expect(view!.state.sliceDoc(0, view!.state.doc.length)).toBe(source);
    expect(document.querySelector(".cm-md-code-line")).not.toBeNull();
    expect(document.querySelector(".cm-md-code-block-widget")).toBeNull();
  });

  it("filters language suggestions and replaces CodeInfo through history", async () => {
    const source = "```ts\nconst value = 1\n```\n\noutside";
    const parent = await createTestView(
      source,
      source.indexOf("value"),
      { documentId: null, documentPath: null },
      history(),
    );
    const input = parent.querySelector<HTMLInputElement>(".cm-md-code-language-combobox input")!;
    expect(input).not.toBeNull();
    input.focus();
    input.value = "j";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    const labels = [...parent.querySelectorAll(".cm-md-code-language-options button")]
      .map((option) => option.textContent);
    expect(labels).toContain("Java");
    expect(labels).toContain("JavaScript");

    const javascript = parent.querySelector<HTMLButtonElement>("[data-language-id='javascript']")!;
    javascript.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }));
    await Promise.resolve();
    expect(view!.state.doc.toString()).toContain("```javascript");
    expect(undo(view!)).toBe(true);
    expect(view!.state.doc.toString()).toBe(source);
  });

  it("selects code language suggestions with arrow keys and Enter", async () => {
    const source = "```ts\nconst value = 1\n```";
    const parent = await createTestView(source, source.indexOf("value"));
    const input = parent.querySelector<HTMLInputElement>(".cm-md-code-language-combobox input")!;
    input.focus();
    input.value = "j";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    const options = [...parent.querySelectorAll<HTMLButtonElement>(".cm-md-code-language-options button")];
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    const highlighted = parent.querySelector<HTMLButtonElement>(".cm-md-code-language-options .is-highlighted");
    expect(highlighted?.dataset.languageId).toBe(options[1]?.dataset.languageId);
    expect(input.getAttribute("aria-activedescendant")).toBe(highlighted?.id);

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(view!.state.doc.toString()).toContain(`\`\`\`${highlighted?.dataset.languageId}`);
  });

  it("copies only the editable code body", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const source = "```js\nconst value = 1\n```\n\noutside";
    const parent = await createTestView(source, source.length);
    const copy = parent.querySelector<HTMLButtonElement>(".cm-md-code-copy-button")!;
    expect(copy.textContent).toBe("");
    expect(copy.querySelector("svg")).not.toBeNull();
    expect(copy.getAttribute("aria-label")).toBe("复制代码块内容");
    copy.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, cancelable: true }));
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith("const value = 1");
    expect(copy.classList.contains("is-copied")).toBe(true);
    expect(copy.getAttribute("aria-label")).toBe("代码块已复制");
    expect(parent.querySelector<HTMLInputElement>(".cm-md-code-language-combobox input")?.value).toBe("js");
  });

  it("renders Markdown structure immediately after a paste transaction", async () => {
    const parent = await createTestView("");
    const source = [
      "# Pasted heading",
      "",
      "| Feature | Status |",
      "| --- | --- |",
      "| Table | Ready |",
      "",
      "```js",
      "const pasted = true",
      "```",
      "",
      "outside",
    ].join("\n");

    view!.dispatch({
      changes: { from: 0, insert: source },
      selection: { anchor: source.length },
      userEvent: "input.paste",
    });
    await Promise.resolve();

    expect(parent.querySelector(".cm-md-heading-1")).not.toBeNull();
    expect(parent.querySelector(".cm-md-table-widget")).not.toBeNull();
    expect(parent.querySelector(".cm-md-code-line")?.textContent).toContain("const pasted = true");
  });

  it("shows an editable block formula with a live rendered preview", async () => {
    const source = "$$\n\\frac{a}{b}\n$$\n\noutside";
    const expression = source.indexOf("\\frac");
    const parent = await createTestView(source, expression);

    expect(parent.querySelector(".cm-md-math-source-block")).not.toBeNull();
    expect(parent.querySelector(".cm-md-math-widget-preview")).not.toBeNull();
    await vi.waitFor(() => {
      expect(parent.querySelector(".cm-md-math-widget-preview .katex")).not.toBeNull();
    });

    view!.dispatch({ changes: { from: expression + 6, to: expression + 7, insert: "x" } });
    await Promise.resolve();
    expect(view!.state.doc.toString()).toContain("\\frac{x}{b}");
    await vi.waitFor(() => {
      expect(parent.querySelector(".cm-md-math-widget-preview")?.textContent).toContain("x");
    });
  });

  it("reveals image Markdown when its widget is pressed", async () => {
    const source = "![alt](https://example.com/image.png)\n\noutside";
    const updates: ViewUpdate[] = [];
    const parent = await createTestView(
      source,
      source.length,
      undefined,
      EditorView.updateListener.of((update) => updates.push(update)),
    );
    updates.length = 0;
    const widget = parent.querySelector<HTMLElement>(".cm-md-image-widget");
    expect(widget).not.toBeNull();

    widget!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }),
    );

    expect(parent.querySelector(".cm-md-image-widget-active-preview")).not.toBeNull();
    expect(view!.state.selection.main.head).toBe(source.indexOf("alt"));
    expect(updates).toHaveLength(1);
    expect(updates[0].transactions).toHaveLength(1);
    expect(
      updates[0].transactions[0].effects.some((effect) =>
        effect.is(forceActiveRangesEffect),
      ),
    ).toBe(true);

    await Promise.resolve();
    expect(updates).toHaveLength(1);
    expect(parent.querySelector(".cm-md-image-source")).not.toBeNull();
  });

  it("reveals scaled HTML image source above the same centered preview", async () => {
    const source = '<img src="https://example.com/image.png" alt="scaled" style="zoom:67%;" />\n\noutside';
    const parent = await createTestView(source, source.length);
    const widget = parent.querySelector<HTMLElement>(".cm-md-image-widget");
    expect(widget?.classList.contains("cm-md-image-widget-block")).toBe(true);

    widget!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true }),
    );
    await Promise.resolve();

    const preview = parent.querySelector<HTMLElement>(".cm-md-image-widget-active-preview");
    expect(parent.querySelector(".cm-md-image-source")?.textContent).toContain("<img");
    expect(preview?.classList.contains("cm-md-image-widget-block")).toBe(true);
    expect(view!.state.selection.main.head).toBeGreaterThan(source.indexOf("<img"));
    expect(view!.state.selection.main.head).toBeLessThan(source.indexOf("\n\n"));
  });

  it("uses width and zoom aware image height estimates before media mounts", () => {
    expect(estimatedImageHeight(null, 640, 100)).toBe(360);
    expect(estimatedImageHeight("50%", 640, 100)).toBe(180);
    expect(estimatedImageHeight("480px", 640, 67)).toBeCloseTo(180.9);
    expect(estimatedImageHeight(null, 640, 200)).toBe(360);
    expect(estimatedImageHeight(null, 640, 100, { width: 1, height: 1 })).toBe(1);
    expect(estimatedImageHeight(null, 640, 100, { width: 1600, height: 900 })).toBe(360);
    expect(estimatedImageGeometry(null, 640, 67, { width: 300, height: 500 })).toEqual({
      width: 201,
      height: 335,
    });
  });

  it("applies local intrinsic geometry to the mounted image box", async () => {
    mockIPC((command) => {
      if (command === "read_document_asset_metadata") {
        return [{ width: 320, height: 640 }];
      }
      if (command === "read_document_asset") {
        return new Uint8Array([137, 80, 78, 71]).buffer;
      }
      return undefined;
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:zphyr-intrinsic-image"),
    });
    const source = "![portrait](images/portrait-geometry.png)\n\nafter";
    const parent = await createTestView(source, source.length, {
      documentId: "document-intrinsic",
      documentPath: "/tmp/intrinsic.md",
    });

    await vi.waitFor(() => {
      const container = parent.querySelector<HTMLElement>(".cm-md-image-widget-block");
      expect(container?.style.width).toBe("320px");
      expect(container?.style.height).toBe("640px");
      expect(container?.getAttribute("style")).not.toContain("zoom");
    });
  });

  it("loads a visible local image through document-scoped IPC", async () => {
    const commands: string[] = [];
    mockIPC((command) => {
      commands.push(command);
      if (command === "read_document_asset") {
        return new Uint8Array([137, 80, 78, 71]).buffer;
      }
      return undefined;
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:zphyr-local-image"),
    });
    const source = "![local](images/pixel.png)\n\noutside";
    const parent = await createTestView(source, source.length, {
      documentId: "document-1",
      documentPath: "/tmp/note.md",
    });

    await vi.waitFor(() => {
      expect(parent.querySelector(".cm-md-image-widget img")?.getAttribute("src")).toBe(
        "blob:zphyr-local-image",
      );
    });
    expect(commands).toContain("read_document_asset");
  });

  it("defers local image DOM updates during an IME composition", async () => {
    let resolveAsset!: (value: ArrayBuffer) => void;
    const asset = new Promise<ArrayBuffer>((resolve) => {
      resolveAsset = resolve;
    });
    const commands: string[] = [];
    mockIPC((command) => {
      commands.push(command);
      return command === "read_document_asset" ? asset : undefined;
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:zphyr-deferred-image"),
    });
    const source = "![deferred](images/deferred-ime.png)\n\noutside";
    const parent = await createTestView(source, source.length, {
      documentId: "document-ime",
      documentPath: "/tmp/ime-note.md",
    });
    await vi.waitFor(() => {
      expect(commands).toContain("read_document_asset");
    });

    view!.contentDOM.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "中" }),
    );
    resolveAsset(new Uint8Array([137, 80, 78, 71]).buffer);
    for (let count = 0; count < 6; count += 1) await Promise.resolve();

    const container = parent.querySelector<HTMLElement>(".cm-md-image-widget");
    const image = container?.querySelector("img");
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
    expect(image?.getAttribute("src")).not.toBe("blob:zphyr-deferred-image");
    expect(container?.classList.contains("cm-md-image-widget-loading")).toBe(true);

    view!.contentDOM.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中" }),
    );
    await vi.waitFor(() => {
      expect(image?.getAttribute("src")).toBe("blob:zphyr-deferred-image");
    });
    expect(container?.classList.contains("cm-md-image-widget-loading")).toBe(false);
  });

  it("does not rebuild widgets during an IME composition", async () => {
    editorPerformanceMetrics.clear();
    const source = "$x^2$ outside";
    await createTestView(source);
    const before = editorPerformanceMetrics.summary("typora-decoration")?.count;
    expect(before).toBe(1);

    view!.contentDOM.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "x" }),
    );
    view!.dispatch({
      changes: { from: 0, insert: "中" },
      selection: { anchor: source.length + 1 },
    });
    await Promise.resolve();
    expect(view!.state.doc.toString()).toBe(`中${source}`);
    expect(view!.state.selection.main.head).toBe(source.length + 1);
    const mappedAtomicRanges: Array<{ from: number; to: number }> = [];
    for (const provideRanges of view!.state.facet(EditorView.atomicRanges)) {
      provideRanges(view!).between(0, view!.state.doc.length, (from, to) => {
        mappedAtomicRanges.push({ from, to });
      });
    }
    expect(mappedAtomicRanges).toContainEqual({ from: 1, to: 6 });
    expect(editorPerformanceMetrics.summary("typora-decoration")?.count).toBe(
      before,
    );

    view!.contentDOM.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中" }),
    );
    await Promise.resolve();
    expect(editorPerformanceMetrics.summary("typora-decoration")?.count).toBe(
      before! + 1,
    );

    view!.contentDOM.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中" }),
    );
    await Promise.resolve();
    expect(editorPerformanceMetrics.summary("typora-decoration")?.count).toBe(
      before! + 1,
    );
  });

  it("rebuilds a multi-line selection only when it reaches a replacement", async () => {
    editorPerformanceMetrics.clear();
    const source = "first **bold** line\nsecond line\nthird $x$ line";
    await createTestView(source, 0);
    const before = editorPerformanceMetrics.summary("typora-decoration")?.count;
    const mathFrom = source.indexOf("$x$");

    for (const head of [22, 27, mathFrom - 1]) {
      view!.dispatch({ selection: { anchor: 0, head } });
      await Promise.resolve();
    }
    expect(editorPerformanceMetrics.summary("typora-decoration")?.count).toBe(before);

    view!.dispatch({ selection: { anchor: 0, head: source.length } });
    await Promise.resolve();

    expect(editorPerformanceMetrics.summary("typora-decoration")?.count).toBe(before! + 1);
    expect(document.querySelector(".cm-md-math-source-inline")).not.toBeNull();

    view!.dispatch({ selection: { anchor: 0, head: source.length - 1 } });
    await Promise.resolve();
    expect(editorPerformanceMetrics.summary("typora-decoration")?.count).toBe(before! + 1);
  });

  it("does not render media or math outside the viewport overscan", async () => {
    editorPerformanceMetrics.clear();
    const source = [
      "start",
      "plain paragraph\n\n".repeat(5_000),
      "![far](https://example.com/far.png) $far^2$",
    ].join("\n");
    const parent = await createTestView(source, 0);

    expect(parent.querySelector(".cm-md-image-widget")).toBeNull();
    expect(parent.querySelector(".cm-md-math-widget")).toBeNull();
    const summary = editorPerformanceMetrics.summary("typora-decoration");
    expect(summary?.latestDocumentLength).toBe(source.length);
  });

  it("keeps offscreen structural replacements in the persistent range set", async () => {
    const spacer = "plain paragraph\n\n".repeat(5_000);
    const farImage = "![far](https://example.com/far.png)";
    const source = `start\n\n${spacer}${farImage}`;
    const imageFrom = source.indexOf(farImage);
    await createTestView(source, 0);

    const atomicRanges: Array<{ from: number; to: number }> = [];
    for (const provideRanges of view!.state.facet(EditorView.atomicRanges)) {
      provideRanges(view!).between(0, source.length, (from, to) => {
        atomicRanges.push({ from, to });
      });
    }

    expect(atomicRanges).toContainEqual({
      from: imageFrom,
      to: imageFrom + farImage.length,
    });
    expect(document.querySelector(".cm-md-image-widget")).toBeNull();

    view!.scrollDOM.dispatchEvent(new Event("scroll"));
    await Promise.resolve();
    const afterScroll: Array<{ from: number; to: number }> = [];
    for (const provideRanges of view!.state.facet(EditorView.atomicRanges)) {
      provideRanges(view!).between(0, source.length, (from, to) => {
        afterScroll.push({ from, to });
      });
    }
    expect(afterScroll).toContainEqual({
      from: imageFrom,
      to: imageFrom + farImage.length,
    });

    view!.dispatch({ changes: { from: 0, to: 5, insert: "begin" } });
    await Promise.resolve();
    const afterLocalEdit: Array<{ from: number; to: number }> = [];
    for (const provideRanges of view!.state.facet(EditorView.atomicRanges)) {
      provideRanges(view!).between(0, source.length, (from, to) => {
        afterLocalEdit.push({ from, to });
      });
    }
    expect(afterLocalEdit).toContainEqual({
      from: imageFrom,
      to: imageFrom + farImage.length,
    });
  });

  it("keeps offscreen layout decorations and does not refresh them on scroll", async () => {
    const updates: ViewUpdate[] = [];
    const mixedFixture = readFileSync(
      resolve("tests/fixtures/scroll-stability.md"),
      "utf8",
    );
    const spacer = `${mixedFixture}\n\n`.repeat(80);
    const tail = "# Far heading\n\n**far bold**\n\n```js\nconst far = true\n```";
    const source = `${spacer}${tail}`;
    await createTestView(
      source,
      0,
      { documentId: null, documentPath: null },
      EditorView.updateListener.of((update) => updates.push(update)),
    );
    const farFrom = source.indexOf("# Far");
    const classes: string[] = [];
    view!.state.field(typoraLayoutDecorationField).between(farFrom, source.length, (_from, _to, decoration) => {
      const className = decoration.spec.class;
      if (typeof className === "string") classes.push(className);
    });
    expect(classes.some((value) => value.includes("cm-md-heading-1"))).toBe(true);
    expect(classes.some((value) => value.includes("cm-md-marker-hidden"))).toBe(true);
    expect(classes.some((value) => value.includes("cm-md-code-line"))).toBe(true);

    updates.length = 0;
    view!.scrollDOM.dispatchEvent(new Event("scroll"));
    await Promise.resolve();
    expect(
      updates.some((update) => update.transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(setLayoutDecorations)),
      )),
    ).toBe(false);
  });

  it("keeps decorated text lines on one measured line box", () => {
    const css = readFileSync(
      resolve("src/editor/typora-mode/typora-mode.css"),
      "utf8",
    );
    const theme = readFileSync(resolve("src/editor/theme.ts"), "utf8");
    const codeLineRule = css.match(/\.cm-line\.cm-md-code-line\s*\{([^}]*)\}/s)?.[1] ?? "";
    const fenceLineRule = css.match(/\.cm-line\.cm-md-code-fence-line\s*\{([^}]*)\}/s)?.[1] ?? "";

    expect(theme).toContain('overflowAnchor: "none"');
    expect(theme).toContain('scrollBehavior: "auto"');
    expect(theme).toContain('lineHeight: "var(--editor-line-height)"');
    expect(codeLineRule).toContain("line-height: var(--editor-line-height)");
    expect(fenceLineRule).toContain("line-height: var(--editor-line-height)");
    expect(css).not.toMatch(/\.cm-line[^{}]*\{[^{}]*padding-(?:top|bottom):/s);
  });

  it("stores measured widget geometry in the document session and isolates themes", () => {
    const element = document.createElement("div");
    document.body.append(element);
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
      height: 214,
    } as DOMRect);
    const requestMeasure = vi.fn((request) => {
      const height = request.read(view);
      request.write?.(height, view);
    });
    const measureView = {
      composing: false,
      requestMeasure,
    } as unknown as EditorView;
    const lightParts: WidgetGeometryKeyParts = {
      kind: "table",
      source: "| a |",
      theme: "light",
      widthBucket: 640,
      variant: "rendered",
    };
    const darkParts = { ...lightParts, theme: "dark" };
    const lightKey = widgetGeometryKey(geometryRegistry, lightParts);
    const darkKey = widgetGeometryKey(geometryRegistry, darkParts);

    requestWidgetMeasure(measureView, element, geometryRegistry, lightKey, lightParts);

    expect(requestMeasure).toHaveBeenCalledOnce();
    expect(geometryRegistry.estimatedHeight(lightKey, 72)).toBe(214);
    expect(geometryRegistry.estimatedHeight(darkKey, 72)).toBe(72);
  });

  it("keeps rendered HTML blocks in document flow instead of a card", () => {
    const css = readFileSync(
      resolve("src/editor/typora-mode/typora-mode.css"),
      "utf8",
    );
    const htmlRule = css.match(/\.cm-md-html-widget\s*\{([^}]*)\}/s)?.[1] ?? "";

    expect(htmlRule).toContain("padding: 0");
    expect(htmlRule).toContain("border: 0");
    expect(htmlRule).toContain("background: transparent");
    expect(htmlRule).not.toContain("border-radius");
  });

  it("keeps decoration refreshes out of CodeMirror history", async () => {
    const source = "before ![image](image.png) after";
    await createTestView(source, 0, undefined, history());

    view!.dispatch({
      changes: { from: 0, to: 6, insert: "changed" },
      userEvent: "input.type",
    });
    await Promise.resolve();
    expect(view!.state.doc.toString()).toBe(
      "changed ![image](image.png) after",
    );

    expect(undo(view!)).toBe(true);
    await Promise.resolve();
    expect(view!.state.doc.toString()).toBe(source);
    expect(undo(view!)).toBe(false);
    expect(redo(view!)).toBe(true);
  });

  it("preserves multiple selections across decoration refreshes", async () => {
    const source = "first ![one](one.png)\n\nsecond ![two](two.png)";
    await createTestView(
      source,
      0,
      undefined,
      EditorState.allowMultipleSelections.of(true),
    );
    const heads = [source.indexOf("first"), source.indexOf("second")];

    view!.dispatch({
      selection: EditorSelection.create(
        heads.map((head) => EditorSelection.cursor(head)),
      ),
    });
    await Promise.resolve();

    expect(view!.state.selection.ranges.map((range) => range.head)).toEqual(
      heads,
    );
  });
});

describe("image path resolution", () => {
  it("leaves browser and remote sources untouched", () => {
    const context = { documentId: null, documentPath: "/tmp/doc.md" };
    expect(resolveImageSource("images/a.png", context)).toEqual({
      kind: "url",
      value: "images/a.png",
    });
    expect(resolveImageSource("https://example.com/a.png", context)).toEqual({
      kind: "url",
      value: "https://example.com/a.png",
    });
  });

  it("routes decoded local paths through document-scoped desktop IPC", () => {
    mockConvertFileSrc("macos");
    expect(
      resolveImageSource("images/a%20b.png", {
        documentId: "document-1",
        documentPath: "/Users/me/docs/note.md",
      }),
    ).toEqual({
      kind: "local",
      value: "images/a b.png",
      documentId: "document-1",
    });

    clearMocks();
    mockConvertFileSrc("windows");
    expect(
      resolveImageSource("..\\assets\\a.png", {
        documentId: "document-2",
        documentPath: "C:\\docs\\notes\\note.md",
      }),
    ).toEqual({
      kind: "local",
      value: "..\\assets\\a.png",
      documentId: "document-2",
    });
  });
});

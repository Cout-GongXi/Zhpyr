import "katex/dist/katex.min.css";
import DOMPurify from "dompurify";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import {
  StateEffect,
  StateField,
  type ChangeDesc,
  type EditorState,
  type Extension,
  type Range,
  type Text,
  type Transaction,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { atomicCompositionEnded } from "./composition";
import {
  atomicColorSchemeFacet,
  atomicPlatformServicesFacet,
  type AtomicColorScheme,
} from "./platform";
import { treeGrowthEffect, treeProgressPlugin } from "./tree-progress";

type RichBlockKind = "math" | "mermaid" | "html";

interface RichBlock {
  kind: RichBlockKind;
  from: number;
  to: number;
  source: string;
}

interface PositionRange {
  from: number;
  to: number;
}

interface RichBlockState {
  blocks: readonly RichBlock[];
  decorations: DecorationSet;
  parsedThrough: number;
  focused: boolean;
}

type KatexRenderer = typeof import("katex")["default"];
type MermaidRenderer = typeof import("mermaid")["default"];

const INLINE_MATH_LIMIT = 16 * 1024;
const BLOCK_MATH_LIMIT = 64 * 1024;
const MERMAID_LIMIT = 512 * 1024;
const HTML_LIMIT = 512 * 1024;
const RICH_AUTO_RENDER_DOCUMENT_LIMIT = 512 * 1024;
const MERMAID_CACHE_LIMIT = 32;

let katexLoader: Promise<KatexRenderer> | undefined;
let mermaidLoader: Promise<MermaidRenderer> | undefined;
let mermaidQueue: Promise<void> = Promise.resolve();
let mermaidRenderId = 0;
const mermaidSvgCache = new Map<string, string>();

function loadKatex(): Promise<KatexRenderer> {
  katexLoader ??= import("katex").then((module) => module.default);
  return katexLoader;
}

function loadMermaid(): Promise<MermaidRenderer> {
  mermaidLoader ??= import("mermaid").then((module) => module.default);
  return mermaidLoader;
}

function renderMermaid(source: string, theme: AtomicColorScheme): Promise<string> {
  let resolveResult!: (svg: string) => void;
  let rejectResult!: (error: unknown) => void;
  const result = new Promise<string>((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  mermaidQueue = mermaidQueue.then(async () => {
    try {
      const mermaid = await loadMermaid();
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme: theme === "dark" ? "dark" : "default",
      });
      const rendered = await mermaid.render(`zphyr-atomic-mermaid-${++mermaidRenderId}`, source);
      resolveResult(rendered.svg);
    } catch (error) {
      rejectResult(error);
    }
  });
  return result;
}

class MathWidget extends WidgetType {
  constructor(
    readonly expression: string,
    readonly displayMode: boolean,
    readonly sourceFrom: number,
    readonly autoRender = true,
  ) {
    super();
  }

  eq(other: MathWidget): boolean {
    return this.expression === other.expression &&
      this.displayMode === other.displayMode &&
      this.sourceFrom === other.sourceFrom &&
      this.autoRender === other.autoRender;
  }

  toDOM(view: EditorView): HTMLElement {
    const element = document.createElement(this.displayMode ? "div" : "span");
    element.className = this.displayMode
      ? "cm-atomic-math cm-atomic-math-block is-loading"
      : "cm-atomic-math cm-atomic-math-inline is-loading";
    element.textContent = this.expression;
    element.addEventListener("mousedown", (event) => revealSource(event, view, this.sourceFrom));
    const limit = this.displayMode ? BLOCK_MATH_LIMIT : INLINE_MATH_LIMIT;
    if (this.expression.length > limit) {
      element.classList.remove("is-loading");
      element.classList.add("is-error");
      element.textContent = "Math source is too large to preview";
      return element;
    }
    if (this.displayMode && !this.autoRender) {
      this.mountRenderPrompt(element, view);
    } else {
      this.render(element, view);
    }
    return element;
  }

  private render(element: HTMLElement, view: EditorView): void {
    void loadKatex().then((katex) => {
      if (!element.isConnected) return;
      katex.render(this.expression, element, {
        displayMode: this.displayMode,
        output: "htmlAndMathml",
        strict: "warn",
        throwOnError: false,
        trust: false,
        maxExpand: 1_000,
        maxSize: 20,
      });
      element.classList.remove("is-loading");
      view.requestMeasure();
    }).catch(() => {
      if (!element.isConnected) return;
      element.classList.remove("is-loading");
      element.classList.add("is-error");
    });
  }

  private mountRenderPrompt(element: HTMLElement, view: EditorView): void {
    element.classList.remove("is-loading");
    element.classList.add("is-deferred");
    const message = document.createElement("span");
    message.textContent = "Math preview is deferred in large documents";
    const render = document.createElement("button");
    render.type = "button";
    render.textContent = "Render formula";
    render.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      element.classList.remove("is-deferred", "is-error");
      element.classList.add("is-loading");
      element.textContent = this.expression;
      this.render(element, view);
    });
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Edit source";
    edit.addEventListener("click", (event) => revealSource(event, view, this.sourceFrom));
    element.replaceChildren(message, render, edit);
  }

  get estimatedHeight(): number {
    return this.displayMode ? 72 : -1;
  }

  ignoreEvent(event: Event): boolean {
    return event.type === "mousedown" || event.type === "click";
  }
}

class MermaidWidget extends WidgetType {
  private cancelled = false;
  private timer: number | undefined;

  constructor(
    readonly source: string,
    readonly sourceFrom: number,
    readonly theme: AtomicColorScheme,
    readonly autoRender: boolean,
  ) {
    super();
  }

  eq(other: MermaidWidget): boolean {
    return this.source === other.source &&
      this.sourceFrom === other.sourceFrom &&
      this.theme === other.theme &&
      this.autoRender === other.autoRender;
  }

  toDOM(view: EditorView): HTMLElement {
    this.cancelled = false;
    const container = document.createElement("div");
    container.className = "cm-atomic-mermaid is-loading";
    container.addEventListener("mousedown", (event) => {
      if (!event.composedPath().some((target) => target instanceof HTMLButtonElement)) {
        revealSource(event, view, this.sourceFrom);
      }
    });
    if (this.source.length > MERMAID_LIMIT) {
      container.classList.remove("is-loading");
      container.classList.add("is-error");
      container.textContent = "Mermaid source is too large to preview";
      return container;
    }
    const cached = mermaidSvgCache.get(this.cacheKey);
    if (cached) {
      this.mountSvg(container, view, cached);
    } else if (this.autoRender) {
      container.textContent = "Rendering Mermaid…";
      this.scheduleRender(container, view);
    } else {
      this.mountRenderPrompt(container, view);
    }
    return container;
  }

  private scheduleRender(container: HTMLElement, view: EditorView): void {
    this.timer = window.setTimeout(() => void renderMermaid(this.source, this.theme).then((svg) => {
      if (this.cancelled || !container.isConnected) return;
      cacheMermaidSvg(this.cacheKey, svg);
      this.mountSvg(container, view, svg);
    }).catch((error) => {
      if (this.cancelled || !container.isConnected) return;
      container.classList.remove("is-loading");
      container.classList.add("is-error");
      container.textContent = compactError("Mermaid", error);
      view.requestMeasure();
    }), 120);
  }

  private mountRenderPrompt(container: HTMLElement, view: EditorView): void {
    container.classList.remove("is-loading");
    container.classList.add("is-deferred");
    const message = document.createElement("span");
    message.textContent = "Mermaid preview is deferred in large documents";
    const render = document.createElement("button");
    render.type = "button";
    render.textContent = "Render diagram";
    render.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      container.classList.remove("is-deferred", "is-error");
      container.classList.add("is-loading");
      container.textContent = "Rendering Mermaid…";
      this.scheduleRender(container, view);
    });
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Edit source";
    edit.addEventListener("click", (event) => revealSource(event, view, this.sourceFrom));
    container.replaceChildren(message, render, edit);
  }

  private mountSvg(container: HTMLElement, view: EditorView, svg: string): void {
    const shadow = container.shadowRoot ?? container.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = [
      ":host{all:initial;display:block;color:var(--atomic-editor-fg)}",
      ".root{display:grid;place-items:center;overflow:auto}",
      "svg{display:block;max-width:100%;height:auto;font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}",
    ].join("");
    const root = document.createElement("div");
    root.className = "root";
    root.innerHTML = svg;
    shadow.replaceChildren(style, root);
    container.replaceChildren();
    container.classList.remove("is-loading", "is-error", "is-deferred");
    view.requestMeasure();
  }

  private get cacheKey(): string {
    return `${this.theme}\0${this.source}`;
  }

  destroy(): void {
    this.cancelled = true;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
  }

  get estimatedHeight(): number {
    const lines = this.source.split(/\r\n|\n|\r/).filter((line) => line.trim()).length;
    return Math.max(220, Math.min(1_000, 180 + lines * 24));
  }

  ignoreEvent(event: Event): boolean {
    return event.type === "mousedown" || event.type === "click";
  }
}

class HtmlWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly sourceFrom: number,
    readonly openExternal: (url: string) => void,
  ) {
    super();
  }

  eq(other: HtmlWidget): boolean {
    return this.source === other.source && this.sourceFrom === other.sourceFrom;
  }

  toDOM(view: EditorView): HTMLElement {
    const container = document.createElement("div");
    container.className = "cm-atomic-html";
    container.addEventListener("mousedown", (event) => {
      if (!event.composedPath().some((target) => target instanceof HTMLAnchorElement)) {
        revealSource(event, view, this.sourceFrom);
      }
    });
    if (this.source.length > HTML_LIMIT) {
      container.classList.add("is-error");
      container.textContent = "HTML block is too large to preview";
      return container;
    }
    const shadow = container.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = [
      ":host{all:initial;display:block;contain:content;color:var(--atomic-editor-fg)}",
      ".root{display:flow-root;color:inherit;font:16px/1.65 var(--atomic-editor-font,ui-serif,serif)}",
      ".root *{max-width:100%;box-sizing:border-box}",
      "a{color:var(--atomic-editor-link);text-decoration:underline;cursor:pointer}",
      "pre,code{color:inherit;background:var(--atomic-editor-code-bg)}",
      "table{border-collapse:collapse}th,td{padding:.3em .55em;border:1px solid var(--atomic-editor-border)}",
      "img{max-width:100%;height:auto}",
    ].join("");
    const root = document.createElement("div");
    root.className = "root";
    root.innerHTML = sanitizeHtmlBlock(this.source);
    root.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) return;
      event.preventDefault();
      event.stopPropagation();
      const href = anchor.getAttribute("href") ?? "";
      if (/^(?:https?|mailto|tel):/i.test(href)) this.openExternal(href);
    });
    for (const media of root.querySelectorAll("img")) {
      const settle = () => view.requestMeasure();
      media.addEventListener("load", settle, { once: true });
      media.addEventListener("error", settle, { once: true });
    }
    shadow.append(style, root);
    queueMicrotask(() => {
      if (container.isConnected) view.requestMeasure();
    });
    return container;
  }

  get estimatedHeight(): number {
    const lines = Math.max(1, this.source.split(/\r\n|\n|\r/).length);
    return Math.max(56, Math.min(1_200, 36 + lines * 28));
  }

  ignoreEvent(event: Event): boolean {
    return event.type === "mousedown" || event.type === "click";
  }
}

export function sanitizeHtmlBlock(source: string): string {
  const clean = DOMPurify.sanitize(source, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      "script", "style", "iframe", "object", "embed", "base", "form", "input",
      "button", "textarea", "select", "option", "link", "meta", "video", "audio",
      "source", "track",
    ],
    FORBID_ATTR: ["srcdoc", "srcset", "style", "autofocus", "autoplay"],
    ALLOW_DATA_ATTR: false,
    RETURN_TRUSTED_TYPE: false,
    ALLOWED_URI_REGEXP:
      /^(?:(?:https?|mailto|tel):|(?:data:image\/(?:png|gif|jpeg|jpg|webp|avif);base64,)|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });
  const template = document.createElement("template");
  template.innerHTML = clean;
  for (const image of template.content.querySelectorAll<HTMLImageElement>("img[src]")) {
    const sourceUrl = image.getAttribute("src") ?? "";
    if (/^data:image\//i.test(sourceUrl) && sourceUrl.length > 8 * 1024 * 1024) {
      image.removeAttribute("src");
    }
  }
  return template.innerHTML;
}

const richFocusEffect = StateEffect.define<boolean>();

const richFocusHandlers = EditorView.domEventHandlers({
  focus(_event, view) {
    view.dispatch({ effects: richFocusEffect.of(true) });
    return false;
  },
  blur(_event, view) {
    view.dispatch({ effects: richFocusEffect.of(false) });
    return false;
  },
});

const richBlocksField = StateField.define<RichBlockState>({
  create(state) {
    const target = Math.min(state.doc.length, 64 * 1024);
    const tree = ensureSyntaxTree(state, target, 12) ?? syntaxTree(state);
    const blocks = collectRichBlocks(state, tree, 0, tree.length);
    return {
      blocks,
      decorations: richBlockDecorations(state, blocks, false),
      parsedThrough: tree.length,
      focused: false,
    };
  },
  update(value, transaction) {
    let focused = value.focused;
    for (const effect of transaction.effects) {
      if (effect.is(richFocusEffect)) focused = effect.value;
    }

    let blocks = value.blocks;
    let parsedThrough = value.parsedThrough;
    if (transaction.docChanged) {
      const updated = updateRichBlocks(value, transaction);
      blocks = updated.blocks;
      parsedThrough = updated.parsedThrough;
    } else if (transaction.effects.some((effect) => effect.is(treeGrowthEffect))) {
      const tree = syntaxTree(transaction.state);
      if (tree.length > parsedThrough) {
        blocks = mergeBlocks([
          ...blocks,
          ...collectRichBlocks(transaction.state, tree, parsedThrough, tree.length),
        ]);
        parsedThrough = tree.length;
      }
    }

    const selectionChanged = !transaction.startState.selection.eq(transaction.state.selection);
    const themeChanged = transaction.startState.facet(atomicColorSchemeFacet) !==
      transaction.state.facet(atomicColorSchemeFacet);
    const focusChanged = focused !== value.focused;
    if (
      blocks === value.blocks && !selectionChanged && !themeChanged && !focusChanged &&
      !transaction.effects.some((effect) => effect.is(atomicCompositionEnded))
    ) return value;
    return {
      blocks,
      parsedThrough,
      focused,
      decorations: richBlockDecorations(transaction.state, blocks, focused),
    };
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

const richFocusSynchronizer = ViewPlugin.fromClass(class {
  constructor(view: EditorView) {
    queueMicrotask(() => {
      try {
        const value = view.state.field(richBlocksField, false);
        if (value && value.focused !== view.hasFocus) {
          view.dispatch({ effects: richFocusEffect.of(view.hasFocus) });
        }
      } catch {
        // The mode or view may have changed before the microtask runs.
      }
    });
  }
});

function updateRichBlocks(value: RichBlockState, transaction: Transaction): {
  blocks: readonly RichBlock[];
  parsedThrough: number;
} {
  const oldRanges: PositionRange[] = [];
  const newRanges: PositionRange[] = [];
  transaction.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    oldRanges.push(expandToLines(transaction.startState.doc, fromA, toA));
    newRanges.push(expandToLines(transaction.state.doc, fromB, toB));
  });
  for (const block of value.blocks) {
    if (oldRanges.some((range) => overlaps(block, range))) oldRanges.push(block);
  }
  const invalidOld = mergePositionRanges(oldRanges);
  let mapped = value.blocks
    .filter((block) => !invalidOld.some((range) => overlaps(block, range)))
    .map((block) => mapBlock(block, transaction.changes));

  const invalidNew = mergePositionRanges(newRanges);
  const target = invalidNew.reduce((maximum, range) => Math.max(maximum, range.to), 0);
  const tree = ensureSyntaxTree(transaction.state, target, 12) ?? syntaxTree(transaction.state);
  const fresh = invalidNew.flatMap((range) =>
    collectRichBlocks(transaction.state, tree, range.from, range.to)
  );
  if (fresh.length) mapped = mapped.filter((block) => !fresh.some((entry) => overlaps(block, entry)));
  return {
    blocks: mergeBlocks([...mapped, ...fresh]),
    parsedThrough: tree.length,
  };
}

function collectRichBlocks(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  from: number,
  to: number,
): RichBlock[] {
  const blocks: RichBlock[] = [];
  tree.iterate({
    from: Math.max(0, from - 1),
    to: Math.min(tree.length, to + 1),
    enter(node) {
      if (node.name === "BlockMath") {
        blocks.push({
          kind: "math",
          from: node.from,
          to: node.to,
          source: mathText(node.node, state, BLOCK_MATH_LIMIT + 1),
        });
        return false;
      }
      if (node.name === "FencedCode" && isMermaidFence(node.node, state)) {
        blocks.push({
          kind: "mermaid",
          from: node.from,
          to: node.to,
          source: fencedCodeText(node.node, state, MERMAID_LIMIT + 1),
        });
        return false;
      }
      if (node.name === "HTMLBlock") {
        const source = state.doc.sliceString(node.from, Math.min(node.to, node.from + HTML_LIMIT + 1));
        if (/^\s*<img\b/i.test(source)) return false;
        blocks.push({ kind: "html", from: node.from, to: node.to, source });
        return false;
      }
    },
  });
  return mergeBlocks(blocks);
}

function richBlockDecorations(
  state: EditorState,
  blocks: readonly RichBlock[],
  focused: boolean,
): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const theme = state.facet(atomicColorSchemeFacet);
  const platform = state.facet(atomicPlatformServicesFacet);
  for (const block of blocks) {
    const active = focused && state.selection.ranges.some((range) =>
      range.from <= block.to && range.to >= block.from
    );
    if (active) {
      const first = state.doc.lineAt(block.from).number;
      const last = state.doc.lineAt(block.to).number;
      for (let number = first; number <= last; number += 1) {
        const line = state.doc.line(number);
        ranges.push(Decoration.line({ class: `cm-atomic-${block.kind}-source-line` }).range(line.from));
      }
      ranges.push(Decoration.mark({ class: `cm-atomic-${block.kind}-source` }).range(block.from, block.to));
      continue;
    }
    const widget = block.kind === "math"
      ? new MathWidget(
          block.source,
          true,
          block.from,
          state.doc.length <= RICH_AUTO_RENDER_DOCUMENT_LIMIT,
        )
      : block.kind === "mermaid"
        ? new MermaidWidget(
            block.source,
            block.from,
            theme,
            state.doc.length <= RICH_AUTO_RENDER_DOCUMENT_LIMIT,
          )
        : new HtmlWidget(block.source, block.from, platform.openExternal);
    ranges.push(Decoration.replace({ widget, block: true }).range(block.from, block.to));
  }
  return Decoration.set(ranges, true);
}

const inlineMathPreview = ViewPlugin.fromClass(class {
  decorations: DecorationSet;

  constructor(view: EditorView) {
    this.decorations = buildInlineMath(view);
  }

  update(update: ViewUpdate): void {
    if (update.view.composing) {
      if (update.docChanged) this.decorations = this.decorations.map(update.changes);
      return;
    }
    const refreshEffect = update.transactions.some((transaction) =>
      transaction.effects.some((effect) =>
        effect.is(treeGrowthEffect) || effect.is(atomicCompositionEnded)
      )
    );
    const themeChanged = update.startState.facet(atomicColorSchemeFacet) !==
      update.state.facet(atomicColorSchemeFacet);
    if (
      update.docChanged || update.selectionSet || update.viewportChanged ||
      update.focusChanged || refreshEffect || themeChanged
    ) this.decorations = buildInlineMath(update.view);
  }
}, { decorations: (plugin) => plugin.decorations });

function buildInlineMath(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const visible = mergePositionRanges(view.visibleRanges.map((range) => ({
    from: Math.max(0, range.from - 2_000),
    to: Math.min(view.state.doc.length, range.to + 2_000),
  })));
  const target = visible.reduce((maximum, range) => Math.max(maximum, range.to), 0);
  const tree = ensureSyntaxTree(view.state, target, 8) ?? syntaxTree(view.state);
  for (const visibleRange of visible) {
    tree.iterate({
      from: visibleRange.from,
      to: Math.min(visibleRange.to, tree.length),
      enter(node) {
        if (node.name !== "InlineMath") return;
        const active = view.hasFocus && view.state.selection.ranges.some((range) =>
          range.from <= node.to && range.to >= node.from
        );
        if (active) {
          ranges.push(Decoration.mark({ class: "cm-atomic-math-source" }).range(node.from, node.to));
        } else {
          ranges.push(Decoration.replace({
            widget: new MathWidget(
              mathText(node.node, view.state, INLINE_MATH_LIMIT + 1),
              false,
              node.from,
            ),
          }).range(node.from, node.to));
        }
        return false;
      },
    });
  }
  return Decoration.set(ranges, true);
}

function mathText(node: SyntaxNode, state: EditorState, limit: number): string {
  const pieces: string[] = [];
  let length = 0;
  const cursor = node.cursor();
  if (cursor.firstChild()) {
    do {
      if (cursor.name !== "MathText") continue;
      const separator = pieces.length && node.name === "BlockMath" ? 1 : 0;
      const remaining = Math.max(0, limit - length - separator);
      pieces.push(state.doc.sliceString(cursor.from, Math.min(cursor.to, cursor.from + remaining)));
      length += separator + Math.min(cursor.to - cursor.from, remaining);
      if (length >= limit) break;
    } while (cursor.nextSibling());
  }
  return pieces.join(node.name === "BlockMath" ? "\n" : "");
}

function isMermaidFence(node: SyntaxNode, state: EditorState): boolean {
  const info = node.getChild("CodeInfo");
  return Boolean(info && state.doc.sliceString(info.from, info.to).trim().toLowerCase() === "mermaid");
}

function fencedCodeText(node: SyntaxNode, state: EditorState, limit: number): string {
  const pieces: string[] = [];
  let length = 0;
  const cursor = node.cursor();
  if (cursor.firstChild()) {
    do {
      if (cursor.name !== "CodeText") continue;
      const separator = pieces.length ? 1 : 0;
      const remaining = Math.max(0, limit - length - separator);
      pieces.push(state.doc.sliceString(cursor.from, Math.min(cursor.to, cursor.from + remaining)));
      length += separator + Math.min(cursor.to - cursor.from, remaining);
      if (length >= limit) break;
    } while (cursor.nextSibling());
  }
  return pieces.join("\n");
}

function revealSource(event: MouseEvent, view: EditorView, position: number): void {
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  view.dispatch({ selection: { anchor: Math.min(position, view.state.doc.length) } });
  view.focus();
}

function compactError(kind: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `${kind} rendering failed: ${message.split("\n")[0] || "syntax error"}`;
}

function cacheMermaidSvg(key: string, svg: string): void {
  mermaidSvgCache.delete(key);
  mermaidSvgCache.set(key, svg);
  while (mermaidSvgCache.size > MERMAID_CACHE_LIMIT) {
    const oldest = mermaidSvgCache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    mermaidSvgCache.delete(oldest);
  }
}

function expandToLines(doc: Text, from: number, to: number): PositionRange {
  const first = Math.max(1, doc.lineAt(Math.min(from, doc.length)).number - 1);
  const last = Math.min(doc.lines, doc.lineAt(Math.min(to, doc.length)).number + 1);
  return { from: doc.line(first).from, to: doc.line(last).to };
}

function overlaps(left: PositionRange, right: PositionRange): boolean {
  return left.from <= right.to && left.to >= right.from;
}

function mapBlock(block: RichBlock, changes: ChangeDesc): RichBlock {
  return {
    ...block,
    from: changes.mapPos(block.from, 1),
    to: changes.mapPos(block.to, -1),
  };
}

function mergePositionRanges(ranges: PositionRange[]): PositionRange[] {
  ranges.sort((left, right) => left.from - right.from);
  const merged: PositionRange[] = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (!previous || range.from > previous.to + 1) merged.push({ ...range });
    else previous.to = Math.max(previous.to, range.to);
  }
  return merged;
}

function mergeBlocks(blocks: RichBlock[]): RichBlock[] {
  blocks.sort((left, right) => left.from - right.from || left.to - right.to);
  return blocks.filter((block, index) => {
    const previous = blocks[index - 1];
    return !previous || previous.kind !== block.kind ||
      previous.from !== block.from || previous.to !== block.to;
  });
}

export function richPreview(): Extension {
  return [
    richBlocksField,
    richFocusHandlers,
    richFocusSynchronizer,
    inlineMathPreview,
    treeProgressPlugin,
  ];
}

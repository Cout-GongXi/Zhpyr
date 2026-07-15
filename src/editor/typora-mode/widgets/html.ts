import DOMPurify from "dompurify";
import { type EditorView, WidgetType } from "@codemirror/view";
import {
  currentWidgetThemeKey,
  requestWidgetMeasure,
  stableBlockHeight,
  widgetGeometryKey,
  type WidgetGeometryKeyParts,
  type WidgetGeometryRegistry,
} from "./height-cache";

export class HtmlBlockWidget extends WidgetType {
  private readonly heightEstimate: number;

  constructor(
    readonly source: string,
    readonly sourcePosition: number,
    readonly themeKey = currentWidgetThemeKey(),
    readonly widthBucket = 0,
    readonly sourceTo = sourcePosition + source.length,
    readonly geometryRegistry: WidgetGeometryRegistry | null = null,
  ) {
    super();
    this.heightEstimate = this.geometryRegistry?.estimatedHeight(
      this.heightCacheKey,
      estimatedHtmlBlockHeight(this.source, this.widthBucket),
    ) ?? estimatedHtmlBlockHeight(this.source, this.widthBucket);
  }

  eq(other: HtmlBlockWidget): boolean {
    return (
      other.source === this.source &&
      other.sourcePosition === this.sourcePosition &&
      other.themeKey === this.themeKey &&
      other.widthBucket === this.widthBucket &&
      other.sourceTo === this.sourceTo &&
      other.heightEstimate === this.heightEstimate
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const container = document.createElement("div");
    container.className = "cm-md-html-widget";
    container.dataset.mdSourcePosition = String(this.sourcePosition);
    container.dataset.theme = this.themeKey;
    stableBlockHeight(container, this.heightEstimate);
    const shadow = container.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = [
      ":host{all:initial;display:block;contain:content;color:var(--text-primary)}",
      ".root{display:flow-root;font:16px/1.65 ui-serif,Charter,'Noto Serif SC',serif;color:var(--text-primary)}",
      ".root *{max-width:100%;box-sizing:border-box}",
      "a{color:var(--accent-color)}",
      "pre,code{color:var(--code-text);background:var(--code-bg)}",
      "table,th,td{border-color:var(--widget-border)}",
      "img{max-width:100%;height:auto}",
    ].join("");
    const root = document.createElement("div");
    root.className = "root";
    root.innerHTML = sanitizeHtmlBlock(this.source);
    for (const media of root.querySelectorAll("img, video, audio")) {
      media.addEventListener("load", () =>
        requestWidgetMeasure(view, container, this.geometryRegistry, this.heightCacheKey, this.geometryParts),
      );
      media.addEventListener("loadedmetadata", () =>
        requestWidgetMeasure(view, container, this.geometryRegistry, this.heightCacheKey, this.geometryParts),
      );
      media.addEventListener("error", () =>
        requestWidgetMeasure(view, container, this.geometryRegistry, this.heightCacheKey, this.geometryParts),
      );
    }
    shadow.append(style, root);
    requestWidgetMeasure(view, container, this.geometryRegistry, this.heightCacheKey, this.geometryParts);
    return container;
  }

  get estimatedHeight(): number {
    return this.heightEstimate;
  }

  private get heightCacheKey(): string {
    return widgetGeometryKey(this.geometryRegistry, this.geometryParts);
  }

  private get geometryParts(): WidgetGeometryKeyParts {
    return {
      kind: "html",
      source: this.source,
      theme: this.themeKey,
      widthBucket: this.widthBucket,
      variant: "sanitized-shadow-dom",
    };
  }

  ignoreEvent(): boolean {
    return false;
  }
}

export function estimatedHtmlBlockHeight(source: string, widthBucket: number): number {
  const width = Math.max(240, widthBucket || 640);
  const text = source
    .replace(/<(?:br|hr)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:nbsp|ensp|emsp);/gi, " ")
    .trim();
  const wrappedLines = text
    ? Math.max(1, Math.ceil(text.length / Math.max(20, Math.floor(width / 9))))
    : 1;
  const explicitLines = Math.max(1, source.split(/\r\n|\n|\r/).length);
  const blockTags = (source.match(/<(?:address|article|aside|blockquote|div|dl|fieldset|figure|footer|form|h[1-6]|header|hr|main|nav|ol|p|pre|section|table|ul)\b/gi) ?? []).length;
  const media = (source.match(/<(?:img|video|audio)\b/gi) ?? []).length;
  return Math.max(
    48,
    Math.min(1600, Math.max(wrappedLines, explicitLines) * 26 + blockTags * 16 + media * 240),
  );
}

export function sanitizeHtmlBlock(source: string): string {
  return DOMPurify.sanitize(source, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      "script",
      "iframe",
      "object",
      "embed",
      "base",
      "form",
      "input",
      "button",
      "textarea",
      "select",
      "option",
      "link",
      "meta",
    ],
    FORBID_ATTR: ["srcdoc"],
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP:
      /^(?:(?:https?|mailto|tel):|(?:data:image\/(?:png|gif|jpeg|jpg|webp|avif);base64,)|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });
}

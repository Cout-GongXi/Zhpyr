import { type EditorView, WidgetType } from "@codemirror/view";
import { runOrDeferWidgetUpdate } from "../composition-guard";
import {
  fitWidgetContent,
  requestWidgetMeasure,
  stableBlockHeight,
  widgetGeometryKey,
  type WidgetGeometryKeyParts,
  type WidgetGeometryRegistry,
} from "./height-cache";

type MermaidApi = typeof import("mermaid")["default"];

let mermaidLoader: Promise<MermaidApi> | undefined;
let mermaidRenderId = 0;

function loadMermaid(): Promise<MermaidApi> {
  mermaidLoader ??= import("mermaid").then((module) => module.default);
  return mermaidLoader;
}

export function mermaidThemeFor(themeKey: string): "default" | "dark" {
  return themeKey === "dark" ? "dark" : "default";
}

export class MermaidWidget extends WidgetType {
  private timer: number | undefined;
  private cancelled = false;
  private readonly heightEstimate: number;

  constructor(
    readonly source: string,
    readonly sourcePosition: number,
    readonly themeKey: string,
    readonly widthBucket = 0,
    readonly ownerFrom = sourcePosition,
    readonly ownerTo = sourcePosition + source.length,
    readonly geometryRegistry: WidgetGeometryRegistry | null = null,
  ) {
    super();
    const lines = this.source.split(/\r\n|\n|\r/).filter((line) => line.trim()).length;
    this.heightEstimate = this.geometryRegistry?.estimatedHeight(
      this.heightCacheKey,
      Math.max(220, Math.min(1200, 200 + lines * 24)),
    ) ?? Math.max(220, Math.min(1200, 200 + lines * 24));
  }

  eq(other: MermaidWidget): boolean {
    return (
      other.source === this.source &&
      other.sourcePosition === this.sourcePosition &&
      other.themeKey === this.themeKey &&
      other.widthBucket === this.widthBucket &&
      other.ownerFrom === this.ownerFrom &&
      other.ownerTo === this.ownerTo &&
      other.heightEstimate === this.heightEstimate
    );
  }

  toDOM(view: EditorView): HTMLElement {
    this.cancelled = false;
    const container = document.createElement("div");
    container.className = "cm-md-mermaid-widget cm-md-mermaid-widget-pending";
    container.dataset.mdSourcePosition = String(this.sourcePosition);
    container.dataset.theme = this.themeKey;
    stableBlockHeight(container, this.heightEstimate);
    container.textContent = "Rendering Mermaid...";

    const renderVersion = ++mermaidRenderId;
    this.timer = window.setTimeout(() => {
      void loadMermaid()
        .then((mermaid) => {
          runOrDeferWidgetUpdate(view, () => {
            if (this.cancelled || !container.isConnected) return;
            mermaid.initialize({
              startOnLoad: false,
              securityLevel: "strict",
              theme: mermaidThemeFor(this.themeKey),
              suppressErrorRendering: true,
            });
            void mermaid
              .render(`zphyr-mermaid-${renderVersion}`, this.source)
              .then(({ svg }) => {
                runOrDeferWidgetUpdate(view, () => {
                  if (this.cancelled || !container.isConnected) return;
                  container.classList.remove(
                    "cm-md-mermaid-widget-pending",
                    "cm-md-mermaid-widget-error",
                  );
                  container.replaceChildren();
                  const shadow =
                    container.shadowRoot ?? container.attachShadow({ mode: "open" });
                  shadow.replaceChildren();
                  const style = document.createElement("style");
                  style.textContent =
                    ":host{all:initial;display:block;color:var(--text-primary)} svg{max-width:100%;height:auto;color:inherit;font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}";
                  const wrapper = document.createElement("div");
                  wrapper.className = "mermaid-root";
                  wrapper.innerHTML = svg;
                  shadow.append(style, wrapper);
                  fitWidgetContent(container, wrapper);
                  requestWidgetMeasure(view, container, this.geometryRegistry, this.heightCacheKey, this.geometryParts);
                });
              })
              .catch((error) =>
                renderError(
                  view,
                  container,
                  this.heightCacheKey,
                  this.geometryRegistry,
                  this.geometryParts,
                  () => this.cancelled,
                  error,
                ),
              );
          });
        })
        .catch((error) =>
          renderError(
            view,
            container,
            this.heightCacheKey,
            this.geometryRegistry,
            this.geometryParts,
            () => this.cancelled,
            error,
          ),
        );
    }, 120);

    return container;
  }

  destroy(): void {
    this.cancelled = true;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
  }

  get estimatedHeight(): number {
    return this.heightEstimate;
  }

  private get heightCacheKey(): string {
    return widgetGeometryKey(this.geometryRegistry, this.geometryParts);
  }

  private get geometryParts(): WidgetGeometryKeyParts {
    return {
      kind: "mermaid",
      source: this.source,
      theme: this.themeKey,
      widthBucket: this.widthBucket,
      variant: "rendered",
    };
  }

  ignoreEvent(): boolean {
    return false;
  }
}

function renderError(
  view: EditorView,
  container: HTMLElement,
  heightCacheKey: string,
  geometryRegistry: WidgetGeometryRegistry | null,
  geometryParts: WidgetGeometryKeyParts,
  isCancelled: () => boolean,
  error: unknown,
): void {
  runOrDeferWidgetUpdate(view, () => {
    if (isCancelled() || !container.isConnected) return;
    container.classList.remove("cm-md-mermaid-widget-pending");
    container.classList.add("cm-md-mermaid-widget-error");
    container.textContent = compactError(error);
    requestWidgetMeasure(view, container, geometryRegistry, heightCacheKey, geometryParts);
  });
}

export function compactError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `Mermaid 渲染失败：${message.split("\n")[0] || "语法错误"}`;
}

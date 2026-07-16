import { type EditorView, WidgetType } from "@codemirror/view";
import { runOrDeferWidgetUpdate } from "../composition-guard";
import {
  currentWidgetThemeKey,
  fitWidgetContent,
  requestWidgetMeasure,
  stableBlockHeight,
  widgetGeometryKey,
  type WidgetGeometryKeyParts,
  type WidgetGeometryRegistry,
} from "./height-cache";

type KatexRenderer = typeof import("katex")["default"];
let katexRenderer: Promise<KatexRenderer> | undefined;

function loadKatex(): Promise<KatexRenderer> {
  katexRenderer ??= Promise.all([
    import("katex"),
    import("katex/dist/katex.min.css"),
  ]).then(([module]) => module.default);
  return katexRenderer;
}

export class MathWidget extends WidgetType {
  private readonly heightEstimate: number;

  constructor(
    readonly expression: string,
    readonly displayMode: boolean,
    readonly sourcePosition: number,
    readonly sourcePreview = false,
    readonly themeKey = currentWidgetThemeKey(),
    readonly widthBucket = 0,
    readonly ownerFrom = sourcePosition,
    readonly ownerTo = sourcePosition + expression.length,
    readonly geometryRegistry: WidgetGeometryRegistry | null = null,
  ) {
    super();
    this.heightEstimate = this.displayMode
      ? this.geometryRegistry?.estimatedHeight(this.heightCacheKey, 52) ?? 52
      : -1;
  }

  eq(other: MathWidget): boolean {
    return (
      other.expression === this.expression &&
      other.displayMode === this.displayMode &&
      other.sourcePosition === this.sourcePosition &&
      other.sourcePreview === this.sourcePreview &&
      other.themeKey === this.themeKey &&
      other.widthBucket === this.widthBucket &&
      other.ownerFrom === this.ownerFrom &&
      other.ownerTo === this.ownerTo &&
      other.heightEstimate === this.heightEstimate
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const element = document.createElement(this.displayMode ? "div" : "span");
    element.className = this.displayMode
      ? "cm-md-math-widget cm-md-math-widget-block"
      : "cm-md-math-widget cm-md-math-widget-inline";
    if (this.sourcePreview) element.classList.add("cm-md-math-widget-preview");
    if (this.displayMode) stableBlockHeight(element, this.heightEstimate);
    element.dataset.mdSourcePosition = String(this.sourcePosition);
    element.textContent = this.expression;
    element.classList.add("cm-md-math-widget-pending");
    void loadKatex()
      .then((katex) => {
        runOrDeferWidgetUpdate(view, () => {
          if (!element.isConnected) return;
          try {
            katex.render(this.expression, element, {
              displayMode: this.displayMode,
              output: "htmlAndMathml",
              strict: "warn",
              throwOnError: false,
              trust: false,
            });
            const rendered = element.firstElementChild;
            if (this.displayMode && rendered instanceof HTMLElement) {
              fitWidgetContent(element, rendered);
            }
            element.classList.remove("cm-md-math-widget-pending");
            requestWidgetMeasure(view, element, this.geometryRegistry, this.heightCacheKey, this.geometryParts);
          } catch {
            element.classList.add("cm-md-math-widget-error");
          }
        });
      })
      .catch(() => {
        runOrDeferWidgetUpdate(view, () => {
          if (element.isConnected) {
            element.classList.add("cm-md-math-widget-error");
            requestWidgetMeasure(view, element, this.geometryRegistry, this.heightCacheKey, this.geometryParts);
          }
        });
      });
    return element;
  }

  get estimatedHeight(): number {
    return this.heightEstimate;
  }

  private get heightCacheKey(): string {
    return widgetGeometryKey(this.geometryRegistry, this.geometryParts);
  }

  private get geometryParts(): WidgetGeometryKeyParts {
    return {
      kind: "math",
      source: this.expression,
      theme: this.themeKey,
      widthBucket: this.widthBucket,
      variant: `${this.displayMode ? "block" : "inline"}:${this.sourcePreview ? "preview" : "rendered"}`,
    };
  }

  ignoreEvent(): boolean {
    return false;
  }
}

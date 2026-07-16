import { Facet } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { runOrDeferWidgetUpdate } from "../composition-guard";

export interface WidgetGeometryKeyParts {
  kind: string;
  source: string;
  theme: string;
  widthBucket: number;
  variant: string;
}

interface WidgetGeometryRecord extends WidgetGeometryKeyParts {
  key: string;
  sourceHash: string;
  height: number;
}

/** A document-session-owned, unbounded-by-global-policy geometry store. */
export class WidgetGeometryRegistry {
  private readonly records = new Map<string, WidgetGeometryRecord>();
  private disposed = false;

  constructor(readonly documentId: string) {}

  key(parts: WidgetGeometryKeyParts): string {
    return [
      this.documentId,
      parts.kind,
      hashWidgetSource(parts.source),
      parts.theme,
      String(parts.widthBucket),
      parts.variant,
    ].join("\0");
  }

  estimatedHeight(key: string, fallback: number): number {
    if (this.disposed) return fallback;
    return this.records.get(key)?.height ?? fallback;
  }

  record(key: string, parts: WidgetGeometryKeyParts, height: number): boolean {
    if (this.disposed || !Number.isFinite(height) || height < 1) return false;
    const previous = this.records.get(key);
    if (previous && Math.abs(previous.height - height) < 0.5) return false;
    this.records.set(key, {
      ...parts,
      key,
      sourceHash: hashWidgetSource(parts.source),
      height,
    });
    return true;
  }

  invalidate(match: Partial<Omit<WidgetGeometryKeyParts, "source">> & { source?: string }): void {
    if (this.disposed) return;
    const sourceHash = match.source === undefined ? undefined : hashWidgetSource(match.source);
    for (const [key, record] of this.records) {
      if (match.kind !== undefined && record.kind !== match.kind) continue;
      if (match.theme !== undefined && record.theme !== match.theme) continue;
      if (match.widthBucket !== undefined && record.widthBucket !== match.widthBucket) continue;
      if (match.variant !== undefined && record.variant !== match.variant) continue;
      if (sourceHash !== undefined && record.sourceHash !== sourceHash) continue;
      this.records.delete(key);
    }
  }

  clear(): void {
    this.records.clear();
  }

  dispose(): void {
    this.clear();
    this.disposed = true;
  }

  get size(): number {
    return this.records.size;
  }
}

export const widgetGeometryRegistryFacet = Facet.define<
  WidgetGeometryRegistry | null,
  WidgetGeometryRegistry | null
>({
  combine: (values) => values.at(-1) ?? null,
});

export function currentWidgetThemeKey(): string {
  return document.documentElement.dataset.theme ?? "default";
}

export function widgetGeometryKey(
  registry: WidgetGeometryRegistry | null,
  parts: WidgetGeometryKeyParts,
): string {
  const sourceHash = hashWidgetSource(parts.source);
  return registry?.key(parts) ?? [
    "detached",
    parts.kind,
    sourceHash,
    parts.theme,
    String(parts.widthBucket),
    parts.variant,
  ].join("\0");
}

export function widgetHeightKey(
  kind: string,
  source: string,
  theme = currentWidgetThemeKey(),
  widthBucket = 0,
  variant = "default",
  documentId = "detached",
): string {
  return [documentId, kind, hashWidgetSource(source), theme, String(widthBucket), variant].join("\0");
}

export function editorWidthBucket(view: EditorView): number {
  const width = view.contentDOM.clientWidth || view.dom.clientWidth;
  return Math.max(0, Math.round(width / 16) * 16);
}

export function requestWidgetMeasure(
  view: EditorView,
  element: HTMLElement,
  registry: WidgetGeometryRegistry | null,
  cacheKey: string,
  parts: WidgetGeometryKeyParts,
): void {
  runOrDeferWidgetUpdate(view, () => {
    view.requestMeasure({
      key: element,
      read: () => element.isConnected ? element.getBoundingClientRect().height : null,
      write: (height) => {
        if (height === null) return;
        registry?.record(cacheKey, parts, height);
      },
    });
  });
}

export function stableBlockHeight(element: HTMLElement, height: number): void {
  if (!Number.isFinite(height) || height < 1) return;
  element.style.boxSizing = "border-box";
  element.style.height = `${height}px`;
  element.style.maxHeight = `${height}px`;
}

/** Keep a rendered child inside a geometry-stable outer block without scrollbars. */
export function fitWidgetContent(element: HTMLElement, content: HTMLElement): void {
  const availableWidth = element.clientWidth;
  const availableHeight = element.clientHeight;
  const contentWidth = Math.max(content.scrollWidth, content.offsetWidth);
  const contentHeight = Math.max(content.scrollHeight, content.offsetHeight);
  if (!availableWidth || !availableHeight || !contentWidth || !contentHeight) return;

  const scale = Math.min(1, availableWidth / contentWidth, availableHeight / contentHeight);
  content.style.transformOrigin = "top left";
  content.style.transform = scale < 0.999 ? `scale(${scale})` : "";
  element.dataset.widgetScale = String(scale);
}

export function hashWidgetSource(source: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

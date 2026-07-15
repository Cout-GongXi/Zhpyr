import { Facet } from "@codemirror/state";
import { type EditorView, WidgetType } from "@codemirror/view";
import { resolveTauriInvoke } from "../../sync/tauri-sync";
import { runOrDeferWidgetUpdate } from "../composition-guard";
import {
  showImageContextMenu,
  type ImageActionDetails,
} from "../image-assets";
import {
  currentWidgetThemeKey,
  editorWidthBucket,
  requestWidgetMeasure,
  stableBlockHeight,
  widgetGeometryKey,
  type WidgetGeometryKeyParts,
  type WidgetGeometryRegistry,
} from "./height-cache";

export interface DocumentContext {
  documentId: string | null;
  documentPath: string | null;
}

export type ResolvedImageSource =
  | { kind: "url"; value: string }
  | { kind: "local"; value: string; documentId: string };

const EMPTY_DOCUMENT_CONTEXT: DocumentContext = {
  documentId: null,
  documentPath: null,
};

export const documentContextFacet = Facet.define<
  DocumentContext,
  DocumentContext
>({
  combine(values) {
    return values.length ? values[values.length - 1] : EMPTY_DOCUMENT_CONTEXT;
  },
});

const localImageCache = new Map<string, Promise<string>>();
const MAX_CACHED_IMAGES = 128;
const localImageMetadataCache = new Map<string, Promise<ImageIntrinsicSize | null>>();
const localImageIntrinsicSizeCache = new Map<string, ImageIntrinsicSize | null>();
const pendingMetadataBatches = new Map<string, PendingMetadataBatch>();

interface ImageIntrinsicSize {
  width: number;
  height: number;
}

interface PendingMetadataEntry {
  source: string;
  resolve: (size: ImageIntrinsicSize | null) => void;
}

interface PendingMetadataBatch {
  entries: PendingMetadataEntry[];
  scheduled: boolean;
}

export class ImageWidget extends WidgetType {
  private readonly heightEstimate: number;

  constructor(
    readonly source: ResolvedImageSource,
    readonly alt: string,
    readonly title: string,
    readonly actions: ImageActionDetails,
    readonly active = false,
    readonly width: string | null = null,
    readonly representation: "markdown" | "html" = "markdown",
    readonly zoom = 100,
    readonly themeKey = currentWidgetThemeKey(),
    readonly widthBucket = 0,
    readonly geometryRegistry: WidgetGeometryRegistry | null = null,
  ) {
    super();
    const effectiveZoom = this.representation === "html" ? this.zoom : 100;
    this.heightEstimate = this.geometryRegistry?.estimatedHeight(
      this.heightCacheKey,
      estimatedImageHeight(
        this.width,
        this.widthBucket,
        effectiveZoom,
        intrinsicImageSize(this.source),
      ) + (this.active ? 8.8 * effectiveZoom / 100 : 0),
    ) ?? estimatedImageHeight(
      this.width,
      this.widthBucket,
      effectiveZoom,
      intrinsicImageSize(this.source),
    ) + (this.active ? 8.8 * effectiveZoom / 100 : 0);
  }

  primeIntrinsicSize(view: EditorView): void {
    if (this.source.kind !== "local") return;
    void loadLocalImageMetadata(this.source).then((intrinsic) => {
      if (!intrinsic || view.destroyed) return;
      const effectiveZoom = this.representation === "html" ? this.zoom : 100;
      const height = estimatedImageHeight(
        this.width,
        this.widthBucket,
        effectiveZoom,
        intrinsic,
      ) + (this.active ? 8.8 * effectiveZoom / 100 : 0);
      this.geometryRegistry?.record(this.heightCacheKey, this.geometryParts, height);
      runOrDeferWidgetUpdate(view, () => {
        if (!view.destroyed) view.requestMeasure();
      });
    });
  }

  eq(other: ImageWidget): boolean {
    return (
      other.source.kind === this.source.kind &&
      other.source.value === this.source.value &&
      (other.source.kind !== "local" ||
        (this.source.kind === "local" &&
          other.source.documentId === this.source.documentId)) &&
      other.alt === this.alt &&
      other.title === this.title &&
      other.actions.source === this.actions.source &&
      other.actions.imageFrom === this.actions.imageFrom &&
      other.actions.imageTo === this.actions.imageTo &&
      other.actions.urlFrom === this.actions.urlFrom &&
      other.actions.urlTo === this.actions.urlTo &&
      other.actions.attributeFrom === this.actions.attributeFrom &&
      other.actions.attributeTo === this.actions.attributeTo &&
      other.active === this.active &&
      other.width === this.width &&
      other.representation === this.representation &&
      other.zoom === this.zoom &&
      other.themeKey === this.themeKey
      && other.widthBucket === this.widthBucket
      && other.heightEstimate === this.heightEstimate
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const container = document.createElement("span");
    container.className = "cm-md-image-widget";
    container.dataset.mdSourcePosition = String(this.actions.imageFrom + 2);
    const block = isBlockImageWidget(view, this.actions);
    if (block) {
      container.classList.add("cm-md-image-widget-block");
      const scale = this.representation === "html" && this.zoom > 0
        ? this.zoom / 100
        : 1;
      stableBlockHeight(container, this.heightEstimate / scale);
    }
    if (this.active) container.classList.add("cm-md-image-widget-active-preview");
    if (this.width) container.style.width = this.width;
    if (this.representation === "html" && this.zoom !== 100) {
      container.style.zoom = `${this.zoom}%`;
    }
    container.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void showImageContextMenu(view, this.actions);
    });

    const image = document.createElement("img");
    image.alt = this.alt;
    image.title = this.title;
    image.loading = "lazy";
    image.decoding = "async";
    image.addEventListener("load", () => {
      requestWidgetMeasure(view, container, this.geometryRegistry, this.heightCacheKey, this.geometryParts);
    });
    image.addEventListener("error", () => {
      runOrDeferWidgetUpdate(view, () => {
        if (!container.isConnected) return;
        markImageError(container, this);
        requestWidgetMeasure(view, container, this.geometryRegistry, this.heightCacheKey, this.geometryParts);
      });
    });
    container.append(image);

    if (this.source.kind === "url") {
      image.src = this.source.value;
    } else {
      container.classList.add("cm-md-image-widget-loading");
      void loadLocalImage(this.source)
        .then((url) => {
          runOrDeferWidgetUpdate(view, () => {
            if (!container.isConnected) return;
            image.src = url;
            container.classList.remove("cm-md-image-widget-loading");
            requestWidgetMeasure(view, container, this.geometryRegistry, this.heightCacheKey, this.geometryParts);
          });
        })
        .catch(() => {
          runOrDeferWidgetUpdate(view, () => {
            if (!container.isConnected) return;
            markImageError(container, this);
            requestWidgetMeasure(view, container, this.geometryRegistry, this.heightCacheKey, this.geometryParts);
          });
        });
    }
    return container;
  }

  ignoreEvent(): boolean {
    return false;
  }

  get estimatedHeight(): number {
    return this.heightEstimate;
  }

  private get heightCacheKey(): string {
    const source =
      this.source.kind === "local"
        ? `${this.source.documentId}\0${this.source.value}`
        : this.source.value;
    return widgetGeometryKey(this.geometryRegistry, this.geometryParts);
  }

  private get geometryParts(): WidgetGeometryKeyParts {
    const source = this.source.kind === "local"
      ? `${this.source.documentId}\0${this.source.value}`
      : this.source.value;
    return {
      kind: "image",
      source,
      theme: this.themeKey,
      widthBucket: this.widthBucket,
      variant: `${this.representation}:${this.zoom}:${this.width ?? "auto"}:${this.active ? "active" : "inactive"}`,
    };
  }

  private get ownerRange(): { from: number; to: number } {
    return {
      from: this.actions.imageFrom,
      to: this.actions.attributeTo ?? this.actions.imageTo,
    };
  }
}

export function estimatedImageHeight(
  width: string | null,
  widthBucket: number,
  zoom: number,
  intrinsic: { width: number; height: number } | null = null,
): number {
  const available = widthBucket > 0 ? widthBucket : 640;
  const percentage = /^(\d+(?:\.\d+)?)%$/.exec(width ?? "");
  const pixels = /^(\d+(?:\.\d+)?)px$/.exec(width ?? "");
  const renderedWidth = percentage
    ? available * Number(percentage[1]) / 100
    : pixels
      ? Math.min(available, Number(pixels[1]))
      : intrinsic
        ? Math.min(available, intrinsic.width)
        : available;
  const scale = Number.isFinite(zoom) && zoom > 0 ? zoom / 100 : 1;
  const aspectRatio = intrinsic ? intrinsic.height / intrinsic.width : 9 / 16;
  return Math.max(intrinsic ? 1 : 48, Math.min(720, renderedWidth * aspectRatio) * scale);
}

function intrinsicImageSize(
  source: ResolvedImageSource,
): ImageIntrinsicSize | null {
  if (source.kind === "local") {
    return localImageIntrinsicSizeCache.get(localImageKey(source)) ?? null;
  }
  const match = /^data:image\/(gif|png);base64,([^#?]+)/i.exec(source.value);
  if (!match || typeof atob !== "function") return null;
  try {
    const bytes = atob(match[2]);
    if (match[1].toLowerCase() === "gif" && bytes.length >= 10) {
      return validImageSize(
        bytes.charCodeAt(6) | bytes.charCodeAt(7) << 8,
        bytes.charCodeAt(8) | bytes.charCodeAt(9) << 8,
      );
    }
    if (match[1].toLowerCase() === "png" && bytes.length >= 24) {
      return validImageSize(readBigEndianU32(bytes, 16), readBigEndianU32(bytes, 20));
    }
  } catch {
    return null;
  }
  return null;
}

function readBigEndianU32(bytes: string, offset: number): number {
  return (
    (bytes.charCodeAt(offset) << 24) |
    (bytes.charCodeAt(offset + 1) << 16) |
    (bytes.charCodeAt(offset + 2) << 8) |
    bytes.charCodeAt(offset + 3)
  ) >>> 0;
}

function validImageSize(
  width: number,
  height: number,
): { width: number; height: number } | null {
  return width > 0 && height > 0 && width <= 100_000 && height <= 100_000
    ? { width, height }
    : null;
}

function isBlockImageWidget(
  view: EditorView,
  actions: ImageActionDetails,
): boolean {
  const to = actions.attributeTo ?? actions.imageTo;
  const line = view.state.doc.lineAt(actions.imageFrom);
  return line.to === to &&
    line.text.trim() === view.state.doc.sliceString(actions.imageFrom, to);
}

export { editorWidthBucket };

export function resolveImageSource(
  source: string,
  context: DocumentContext,
): ResolvedImageSource {
  let normalizedSource = unwrapDestination(source);
  if (/^(?:https?:|data:|blob:)/i.test(normalizedSource)) {
    return { kind: "url", value: normalizedSource };
  }

  if (/^file:/i.test(normalizedSource)) {
    try {
      normalizedSource = decodeURIComponent(new URL(normalizedSource).pathname).replace(
        /^\/([A-Za-z]:\/)/,
        "$1",
      );
    } catch {
      return { kind: "url", value: normalizedSource };
    }
  } else {
    normalizedSource = safeDecodeURIComponent(normalizedSource);
  }

  const desktop =
    typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  if (!desktop || !context.documentId) {
    return { kind: "url", value: normalizedSource };
  }
  return {
    kind: "local",
    value: stripQueryAndFragment(normalizedSource),
    documentId: context.documentId,
  };
}

async function loadLocalImage(source: Extract<ResolvedImageSource, { kind: "local" }>) {
  const key = localImageKey(source);
  let cached = localImageCache.get(key);
  if (!cached) {
    cached = readLocalImage(source).then((bytes) =>
      URL.createObjectURL(new Blob([bytes], { type: imageMimeType(source.value) })),
    );
    localImageCache.set(key, cached);
    trimImageCache();
  }
  return cached;
}

function loadLocalImageMetadata(
  source: Extract<ResolvedImageSource, { kind: "local" }>,
): Promise<ImageIntrinsicSize | null> {
  const key = localImageKey(source);
  let cached = localImageMetadataCache.get(key);
  if (cached) return cached;

  let resolveMetadata!: (size: ImageIntrinsicSize | null) => void;
  cached = new Promise<ImageIntrinsicSize | null>((resolve) => {
    resolveMetadata = resolve;
  });
  localImageMetadataCache.set(key, cached);
  const batch = pendingMetadataBatches.get(source.documentId) ?? {
    entries: [],
    scheduled: false,
  };
  batch.entries.push({ source: source.value, resolve: resolveMetadata });
  pendingMetadataBatches.set(source.documentId, batch);
  if (!batch.scheduled) {
    batch.scheduled = true;
    queueMicrotask(() => void flushLocalImageMetadataBatch(source.documentId));
  }
  void cached.then((size) => localImageIntrinsicSizeCache.set(key, size));
  return cached;
}

async function flushLocalImageMetadataBatch(documentId: string): Promise<void> {
  const batch = pendingMetadataBatches.get(documentId);
  if (!batch) return;
  pendingMetadataBatches.delete(documentId);
  const entries = batch.entries;
  try {
    const invoke = await resolveTauriInvoke();
    const metadata = invoke
      ? await invoke<Array<ImageIntrinsicSize | null>>(
          "read_document_asset_metadata",
          { documentId, sources: entries.map((entry) => entry.source) },
        )
      : [];
    entries.forEach((entry, index) => entry.resolve(validImageMetadata(metadata[index])));
  } catch {
    entries.forEach((entry) => entry.resolve(null));
  }
}

function validImageMetadata(value: ImageIntrinsicSize | null | undefined): ImageIntrinsicSize | null {
  return value ? validImageSize(value.width, value.height) : null;
}

function localImageKey(source: Extract<ResolvedImageSource, { kind: "local" }>): string {
  return `${source.documentId}\0${source.value}`;
}

async function readLocalImage(
  source: Extract<ResolvedImageSource, { kind: "local" }>,
): Promise<Uint8Array<ArrayBuffer>> {
  const invoke = await resolveTauriInvoke();
  if (!invoke) throw new Error("Tauri runtime is not available");
  const response = await invoke<ArrayBuffer | Uint8Array | number[]>(
    "read_document_asset",
    { documentId: source.documentId, source: source.value },
  );
  if (response instanceof ArrayBuffer) return new Uint8Array(response);
  if (response instanceof Uint8Array) {
    return new Uint8Array(
      response.buffer.slice(
        response.byteOffset,
        response.byteOffset + response.byteLength,
      ),
    );
  }
  return Uint8Array.from(response);
}

function trimImageCache(): void {
  while (localImageCache.size > MAX_CACHED_IMAGES) {
    const oldest = localImageCache.entries().next().value as
      | [string, Promise<string>]
      | undefined;
    if (!oldest) return;
    localImageCache.delete(oldest[0]);
    void oldest[1].then((url) => setTimeout(() => URL.revokeObjectURL(url), 0));
  }
}

function markImageError(container: HTMLElement, widget: ImageWidget): void {
  container.classList.remove("cm-md-image-widget-loading");
  container.classList.add("cm-md-image-widget-error");
  container.title = `图片加载失败：${widget.alt || widget.source.value}`;
}

function unwrapDestination(source: string): string {
  const trimmed = source.trim();
  return trimmed.startsWith("<") && trimmed.endsWith(">")
    ? trimmed.slice(1, -1)
    : trimmed;
}

function stripQueryAndFragment(path: string): string {
  return path.split(/[?#]/, 1)[0];
}

function imageMimeType(path: string): string {
  const extension = path.split(".").pop()?.toLowerCase();
  const types: Record<string, string> = {
    avif: "image/avif",
    bmp: "image/bmp",
    gif: "image/gif",
    ico: "image/x-icon",
    jpeg: "image/jpeg",
    jpg: "image/jpeg",
    png: "image/png",
    svg: "image/svg+xml",
    webp: "image/webp",
  };
  return (extension && types[extension]) || "application/octet-stream";
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

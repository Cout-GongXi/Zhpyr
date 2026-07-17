import type {
  AtomicAssetMutation,
  AtomicDocumentContext,
  AtomicPlatformServices,
} from "@zphyr/atomic-editor";
import { insertImagePaths } from "@zphyr/atomic-editor";
import type { EditorView } from "@codemirror/view";
import { requestAppInput } from "../ui/input-dialog";
import { confirmUi } from "../ui/feedback";
import { resolveTauriInvoke } from "./sync/tauri-sync";

interface LoadedImage {
  url: string;
  width?: number;
  height?: number;
}

const localImageCache = new Map<string, Promise<LoadedImage>>();
const MAX_LOCAL_IMAGES = 128;

function isRemoteSource(source: string): boolean {
  return /^(?:https?:|data:|blob:)/i.test(source.trim());
}

function normalizedLocalSource(source: string): string {
  const trimmed = source.trim().replace(/^<|>$/g, "");
  try {
    return decodeURIComponent(trimmed).split(/[?#]/, 1)[0];
  } catch {
    return trimmed.split(/[?#]/, 1)[0];
  }
}

function mimeType(path: string): string {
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
  return types[extension ?? ""] ?? "application/octet-stream";
}

async function readLocalImage(
  source: string,
  context: AtomicDocumentContext,
): Promise<LoadedImage> {
  if (!context.documentId) throw new Error("document context is unavailable");
  const normalized = normalizedLocalSource(source);
  const key = `${context.documentId}\0${normalized}`;
  let cached = localImageCache.get(key);
  if (!cached) {
    cached = (async () => {
      const invoke = await resolveTauriInvoke();
      if (!invoke) throw new Error("Tauri runtime is unavailable");
      const [response, metadata] = await Promise.all([
        invoke<ArrayBuffer | Uint8Array | number[]>("read_document_asset", {
          documentId: context.documentId,
          source: normalized,
        }),
        invoke<Array<{ width: number; height: number } | null>>(
          "read_document_asset_metadata",
          { documentId: context.documentId, sources: [normalized] },
        ),
      ]);
      const bytes = response instanceof ArrayBuffer
        ? new Uint8Array(response)
        : response instanceof Uint8Array
          ? response
          : Uint8Array.from(response);
      const ownedBytes = new Uint8Array(bytes.byteLength);
      ownedBytes.set(bytes);
      return {
        url: URL.createObjectURL(new Blob([ownedBytes.buffer], { type: mimeType(normalized) })),
        width: metadata[0]?.width,
        height: metadata[0]?.height,
      };
    })();
    localImageCache.set(key, cached);
    while (localImageCache.size > MAX_LOCAL_IMAGES) {
      const oldest = localImageCache.entries().next().value as
        | [string, Promise<LoadedImage>]
        | undefined;
      if (!oldest) break;
      localImageCache.delete(oldest[0]);
      void oldest[1].then(({ url }) => URL.revokeObjectURL(url));
    }
  }
  return cached;
}

async function invokeAssetMutation(
  command: string,
  context: AtomicDocumentContext,
  payload: Record<string, unknown> = {},
): Promise<AtomicAssetMutation> {
  if (!context.documentId || !context.documentPath) {
    throw new Error("请先保存 Markdown 文档，再导入图片");
  }
  const invoke = await resolveTauriInvoke();
  if (!invoke) throw new Error("图片文件操作仅在桌面端可用");
  return invoke<AtomicAssetMutation>(command, {
    documentId: context.documentId,
    ...payload,
  });
}

export const zphyrAtomicPlatformServices: Partial<AtomicPlatformServices> = {
  resolveImage(source) {
    return isRemoteSource(source) ? source : "";
  },
  async loadImage(source, context) {
    if (isRemoteSource(source)) return { url: source };
    return readLocalImage(source, context);
  },
  async chooseImagePaths() {
    if (!("__TAURI_INTERNALS__" in window)) return [];
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      title: "插入图片",
      multiple: true,
      directory: false,
      filters: [{
        name: "Raster images",
        extensions: ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp"],
      }],
    });
    return typeof selected === "string" ? [selected] : selected ?? [];
  },
  async readClipboardImage() {
    if (!("__TAURI_INTERNALS__" in window)) return null;
    const { readImage } = await import("@tauri-apps/plugin-clipboard-manager");
    const image = await readImage();
    const [{ width, height }, rgba] = await Promise.all([image.size(), image.rgba()]);
    if (!width || !height) return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法读取剪贴板图片");
    const pixels = new Uint8ClampedArray(rgba.byteLength);
    pixels.set(rgba);
    context.putImageData(new ImageData(pixels, width, height), 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      (value) => value ? resolve(value) : reject(new Error("无法编码剪贴板图片")),
      "image/png",
    ));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), fileName: `${crypto.randomUUID()}.png` };
  },
  importImagePath(path, context) {
    return invokeAssetMutation("import_image_file", context, { path });
  },
  importImageBytes(bytes, fileName, context) {
    return invokeAssetMutation("import_image_bytes", context, {
      bytes: Array.from(bytes),
      fileName,
    });
  },
  copyImageToAssets(source, context) {
    return invokeAssetMutation("copy_asset_to_assets", context, { source });
  },
  async revealImage(source, context) {
    await invokeAssetMutationCommand("reveal_document_asset", context, { source });
  },
  renameImage(source, newName, context) {
    return invokeAssetMutation("rename_document_asset", context, { source, newName });
  },
  moveImage(source, directory, context) {
    return invokeAssetMutation("move_document_asset", context, { source, directory });
  },
  async setImageClipboard(source, cut, context) {
    await invokeAssetMutationCommand("set_asset_clipboard", context, { source, cut });
  },
  pasteImageAsset(context) {
    return invokeAssetMutation("paste_asset_to_assets", context);
  },
  async undoAssetOperation(operationId) {
    await invokeAssetOperation("undo_asset_operation", operationId);
  },
  async redoAssetOperation(operationId) {
    await invokeAssetOperation("redo_asset_operation", operationId);
  },
  requestText(options) {
    return requestAppInput(options);
  },
  confirmAction(options) {
    return confirmUi({
      title: options.title,
      content: options.message,
      confirmText: options.confirmText,
      danger: options.danger,
    });
  },
  async writeText(text) {
    if ("__TAURI_INTERNALS__" in window) {
      const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
      await writeText(text);
      return;
    }
    await navigator.clipboard.writeText(text);
  },
  reportError(message) {
    window.dispatchEvent(new CustomEvent("zphyr-asset-error", { detail: message }));
  },
  openExternal(url) {
    window.open(url, "_blank", "noopener,noreferrer");
  },
};

async function invokeAssetMutationCommand(
  command: string,
  context: AtomicDocumentContext,
  payload: Record<string, unknown>,
): Promise<void> {
  if (!context.documentId || !context.documentPath) throw new Error("请先保存 Markdown 文档");
  const invoke = await resolveTauriInvoke();
  if (!invoke) throw new Error("图片文件操作仅在桌面端可用");
  await invoke(command, { documentId: context.documentId, ...payload });
}

async function invokeAssetOperation(command: string, operationId: string): Promise<void> {
  const invoke = await resolveTauriInvoke();
  if (!invoke) throw new Error("图片文件操作仅在桌面端可用");
  await invoke(command, { operationId });
}

export async function listenForNativeDrops(
  view: EditorView,
  openMarkdownPaths: (paths: readonly string[]) => void | Promise<void>,
): Promise<() => void> {
  if (!("__TAURI_INTERNALS__" in window)) return () => undefined;
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  return getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type !== "drop") return;
    const markdownPaths = event.payload.paths.filter((path) => /\.(?:md|markdown)$/i.test(path));
    if (markdownPaths.length) void openMarkdownPaths(markdownPaths);
    const paths = event.payload.paths.filter((path) =>
      /\.(?:png|jpe?g|gif|webp|avif|bmp)$/i.test(path)
    );
    if (!paths.length) return;
    const scale = window.devicePixelRatio || 1;
    const x = event.payload.position.x / scale;
    const y = event.payload.position.y / scale;
    const bounds = view.dom.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
    const position = view.posAtCoords({ x, y }) ?? view.state.selection.main.from;
    void insertImagePaths(view, paths, position);
  });
}

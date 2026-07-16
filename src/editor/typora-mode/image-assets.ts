import { Annotation } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import { isDesktopRuntime } from "../files/tauri-files";
import { resolveTauriInvoke } from "../sync/tauri-sync";
import { runOrDeferWidgetUpdate } from "./composition-guard";
import { requestAppInput } from "../../ui/input-dialog";

export interface ImageActionDetails {
  documentId: string | null;
  source: string;
  imageFrom: number;
  imageTo: number;
  urlFrom: number;
  urlTo: number;
  attributeFrom: number | null;
  attributeTo: number | null;
  width: string | null;
  alt: string;
  representation: "markdown" | "html";
  zoom: number;
  local: boolean;
}

interface AssetMutation {
  operationId: string | null;
  markdownPath: string;
}

interface AssetOperationLink {
  operationId: string;
  beforeSource: string;
  afterSource: string;
}

const assetOperationAnnotation = Annotation.define<AssetOperationLink>();
let assetHistoryQueue = Promise.resolve();

export const assetOperationHistory = ViewPlugin.fromClass(
  class {
    private readonly operations: Array<AssetOperationLink & { applied: boolean }> = [];

    update(update: ViewUpdate): void {
      for (const transaction of update.transactions) {
        const operation = transaction.annotation(assetOperationAnnotation);
        if (operation) this.operations.push({ ...operation, applied: true });
      }
      if (!update.docChanged) return;

      const undo = update.transactions.some((transaction) =>
        transaction.isUserEvent("undo"),
      );
      const redo = update.transactions.some((transaction) =>
        transaction.isUserEvent("redo"),
      );
      if (!undo && !redo) return;

      const before = update.startState.doc.toString();
      const after = update.state.doc.toString();
      const candidates = redo ? this.operations : [...this.operations].reverse();
      const operation = candidates.find((entry) =>
        redo
          ? !entry.applied && before.includes(entry.beforeSource) && after.includes(entry.afterSource)
          : entry.applied && before.includes(entry.afterSource) && after.includes(entry.beforeSource),
      );
      if (!operation) return;

      operation.applied = redo;
      assetHistoryQueue = assetHistoryQueue
        .then(async () => {
          const invoke = await resolveTauriInvoke();
          if (!invoke) return;
          await invoke(redo ? "redo_asset_operation" : "undo_asset_operation", {
            operationId: operation.operationId,
          });
        })
        .catch((error) => reportAssetError(error));
    }
  },
);

export async function showImageContextMenu(
  view: EditorView,
  details: ImageActionDetails,
): Promise<void> {
  if (!isDesktopRuntime() || !details.documentId) {
    reportAssetError("图片文件操作仅在已保存的桌面文档中可用");
    return;
  }

  const { CheckMenuItem, Menu, Submenu } = await import("@tauri-apps/api/menu");
  const local = details.local;
  const scales = [25, 33, 50, 67, 100, 150, 200];
  const scaleItems = await Promise.all(
    scales.map((scale) =>
      CheckMenuItem.new({
        id: `image-scale-${scale}`,
        text: `${scale}%`,
        checked: details.zoom === scale,
        action: () => setImageScale(view, details, scale),
      }),
    ),
  );
  const scaleMenu = await Submenu.new({
    id: "image-scale",
    text: "缩放图片",
    items: scaleItems,
  });
  const menu = await Menu.new({
    items: [
      menuItem("reveal", "打开图片位置", local, () =>
        runAssetCommand("reveal_document_asset", details),
      ),
      menuItem("copy-assets", "复制到 assets", true, () =>
        mutateAsset(view, details, "copy_asset_to_assets"),
      ),
      scaleMenu,
      menuItem("rename", "重命名", local, () => renameImage(view, details)),
      menuItem("move", "移动图片到", local, () => moveImage(view, details)),
      { item: "Separator" as const },
      menuItem("cut", "剪切", local, () => setAssetClipboard(details, true)),
      menuItem("copy", "拷贝", local, () => setAssetClipboard(details, false)),
      menuItem("paste", "粘贴", true, () =>
        mutateAsset(view, details, "paste_asset_to_assets"),
      ),
    ],
  });
  await menu.popup();
}

function menuItem(
  id: string,
  text: string,
  enabled: boolean,
  action: () => void | Promise<void>,
) {
  return {
    id: `image-${id}`,
    text,
    enabled,
    action: () => void Promise.resolve(action()).catch(reportAssetError),
  };
}

async function runAssetCommand(
  command: string,
  details: ImageActionDetails,
  extra: Record<string, unknown> = {},
): Promise<unknown> {
  const invoke = await resolveTauriInvoke();
  if (!invoke || !details.documentId) throw new Error("Tauri runtime is not available");
  return invoke(command, {
    documentId: details.documentId,
    source: details.source,
    ...extra,
  });
}

async function mutateAsset(
  view: EditorView,
  details: ImageActionDetails,
  command: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const mutation = (await runAssetCommand(command, details, extra)) as AssetMutation;
  replaceImageDestination(view, details, mutation.markdownPath, mutation.operationId);
}

async function renameImage(view: EditorView, details: ImageActionDetails): Promise<void> {
  const currentName = details.source.split(/[\\/]/).pop() ?? "image.png";
  const name = await requestAppInput({
    title: "重命名",
    label: "新的图片文件名",
    value: currentName,
  });
  if (!name || name === currentName) return;
  await mutateAsset(view, details, "rename_document_asset", { newName: name });
}

async function moveImage(view: EditorView, details: ImageActionDetails): Promise<void> {
  const directory = await requestAppInput({
    title: "移动图片到",
    label: "文档目录下的文件夹",
    value: "assets",
  });
  if (!directory) return;
  await mutateAsset(view, details, "move_document_asset", { directory });
}

async function setAssetClipboard(
  details: ImageActionDetails,
  cut: boolean,
): Promise<void> {
  await runAssetCommand("set_asset_clipboard", details, { cut });
}

export function setImageScale(
  view: EditorView,
  details: ImageActionDetails,
  zoom: number,
): void {
  if (![25, 33, 50, 67, 100, 150, 200].includes(zoom)) return;
  runOrDeferWidgetUpdate(view, () => {
    if (view.destroyed) return;
    view.dispatch({
      changes: {
        from: details.imageFrom,
        to: details.attributeTo ?? details.imageTo,
        insert: serializeImage(details.source, details.alt, zoom),
      },
      userEvent: "input.image.scale",
    });
    view.requestMeasure();
  });
}

export function setImageWidth(
  view: EditorView,
  details: ImageActionDetails,
  value: string,
): boolean {
  const normalized = /^\d+(?:\.\d+)?$/.test(value) ? `${value}%` : value;
  const match = /^(\d+(?:\.\d+)?)(%|px)$/.exec(normalized);
  if (!match) {
    reportAssetError("宽度必须使用百分比或 px，例如 60% 或 480px");
    return false;
  }
  const amount = Number(match[1]);
  if (amount <= 0 || (match[2] === "%" ? amount > 100 : amount > 4000)) {
    reportAssetError("图片宽度超出允许范围");
    return false;
  }

  runOrDeferWidgetUpdate(view, () => {
    if (view.destroyed) return;
    const insert = `{width=${normalized}}`;
    const change =
      details.attributeFrom === null || details.attributeTo === null
        ? { from: details.imageTo, insert }
        : { from: details.attributeFrom, to: details.attributeTo, insert };
    view.dispatch({ changes: change, userEvent: "input.image.width" });
  });
  return true;
}

export function replaceImageDestination(
  view: EditorView,
  details: ImageActionDetails,
  markdownPath: string,
  operationId: string | null,
): void {
  runOrDeferWidgetUpdate(view, () => {
    if (
      view.destroyed ||
      view.state.doc.sliceString(details.urlFrom, details.urlTo) !== details.source
    ) {
      reportAssetError("图片源码已变化，请重新执行文件操作");
      return;
    }
    const insert = details.representation === "html"
      ? escapeHtmlAttribute(markdownPath)
      : markdownDestination(markdownPath);
    const transaction = {
      changes: { from: details.urlFrom, to: details.urlTo, insert },
      userEvent: "input.image.asset",
      ...(operationId
        ? {
            annotations: assetOperationAnnotation.of({
              operationId,
              beforeSource: details.source,
              afterSource: insert,
            }),
          }
        : {}),
    };
    view.dispatch(transaction);
  });
}

function serializeImage(source: string, alt: string, zoom: number): string {
  if (zoom === 100) return `![${escapeMarkdownAlt(alt)}](${markdownDestination(source)})`;
  return `<img src="${escapeHtmlAttribute(source)}" alt="${escapeHtmlAttribute(alt)}" style="zoom:${zoom}%;" />`;
}

function markdownDestination(source: string): string {
  return /[\s()]/.test(source) ? `<${source}>` : source;
}

function escapeMarkdownAlt(alt: string): string {
  return alt.replace(/\\/g, "\\\\").replace(/]/g, "\\]");
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function reportAssetError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  window.dispatchEvent(new CustomEvent("zphyr-asset-error", { detail: message }));
}

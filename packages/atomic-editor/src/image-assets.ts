import { Annotation, type ChangeDesc, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import {
  atomicDocumentContextFacet,
  atomicPlatformServicesFacet,
  atomicTransactionOrigin,
  type AtomicAssetMutation,
  type AtomicDocumentContext,
  type AtomicPlatformServices,
} from "./platform";

interface AssetOperationLink {
  operationId: string;
  from: number;
  beforeText: string;
  afterText: string;
}

interface TrackedAssetOperation extends AssetOperationLink {
  applied: boolean;
}

const MAX_TRACKED_OPERATIONS = 128;
const assetOperationAnnotation = Annotation.define<readonly AssetOperationLink[]>();

export async function chooseAndInsertImages(view: EditorView): Promise<boolean> {
  const platform = view.state.facet(atomicPlatformServicesFacet);
  if (!platform.chooseImagePaths) return report(platform, "Image picker is unavailable");
  const paths = await platform.chooseImagePaths();
  if (!paths.length) return false;
  return insertImagePaths(view, paths);
}

export async function insertImagePaths(
  view: EditorView,
  paths: readonly string[],
  position = view.state.selection.main.from,
): Promise<boolean> {
  const platform = view.state.facet(atomicPlatformServicesFacet);
  const context = view.state.facet(atomicDocumentContextFacet);
  if (!context.documentId || !context.documentPath) {
    return report(platform, "Save the Markdown document before importing images");
  }
  if (!platform.importImagePath) return report(platform, "Image import is unavailable");
  return importAndInsert(
    view,
    paths.map((path) => ({
      alt: fileStem(path),
      import: () => platform.importImagePath!(path, context),
    })),
    position,
    platform,
  );
}

export async function insertImageFiles(
  view: EditorView,
  files: readonly File[],
  position = view.state.selection.main.from,
): Promise<boolean> {
  const platform = view.state.facet(atomicPlatformServicesFacet);
  const context = view.state.facet(atomicDocumentContextFacet);
  if (!context.documentId || !context.documentPath) {
    return report(platform, "Save the Markdown document before importing images");
  }
  if (!platform.importImageBytes) return report(platform, "Clipboard image import is unavailable");
  const images = files.filter((file) => file.type.startsWith("image/"));
  if (!images.length) return false;
  return importAndInsert(
    view,
    images.map((file, index) => ({
      alt: fileStem(file.name) || `pasted-image-${index + 1}`,
      import: async () => platform.importImageBytes!(
        new Uint8Array(await file.arrayBuffer()),
        file.name || `pasted-image-${index + 1}.png`,
        context,
      ),
    })),
    position,
    platform,
  );
}

export function replaceImageWithAsset(
  view: EditorView,
  from: number,
  to: number,
  replacement: string,
  mutation: AtomicAssetMutation,
): boolean {
  const beforeText = view.state.doc.sliceString(from, to);
  if (from < 0 || to < from || to > view.state.doc.length) return false;
  const links = mutation.operationId
    ? [{ operationId: mutation.operationId, from, beforeText, afterText: replacement }]
    : [];
  view.dispatch({
    changes: { from, to, insert: replacement },
    selection: { anchor: from + replacement.length },
    annotations: [
      atomicTransactionOrigin.of("image"),
      assetOperationAnnotation.of(links),
    ],
    userEvent: "input.image.asset",
  });
  return true;
}

async function importAndInsert(
  view: EditorView,
  requests: readonly { alt: string; import: () => Promise<AtomicAssetMutation> }[],
  position: number,
  platform: AtomicPlatformServices,
): Promise<boolean> {
  const imported: Array<{ alt: string; mutation: AtomicAssetMutation }> = [];
  try {
    for (const request of requests) {
      imported.push({ alt: request.alt, mutation: await request.import() });
    }
  } catch (error) {
    await rollbackImports(imported, platform);
    return report(platform, errorMessage(error));
  }
  if (view.destroyed) {
    await rollbackImports(imported, platform);
    return false;
  }

  const at = Math.max(0, Math.min(position, view.state.doc.length));
  const entries = imported.map(({ alt, mutation }) =>
    `![${escapeMarkdownAlt(alt)}](${markdownDestination(mutation.markdownPath)})`
  );
  const prefix = at > 0 && view.state.doc.sliceString(at - 1, at) !== "\n" ? "\n\n" : "";
  const suffix = at < view.state.doc.length && view.state.doc.sliceString(at, at + 1) !== "\n"
    ? "\n\n"
    : "";
  const inserted = `${prefix}${entries.join("\n\n")}${suffix}`;
  const links: AssetOperationLink[] = [];
  for (const { mutation } of imported) {
    const operationId = mutation.operationId;
    if (operationId) {
      links.push({
        operationId,
        from: at,
        beforeText: "",
        afterText: inserted,
      });
    }
  }
  view.dispatch({
    changes: { from: at, insert: inserted },
    selection: { anchor: at + inserted.length },
    annotations: [
      atomicTransactionOrigin.of("image"),
      assetOperationAnnotation.of(links),
    ],
    userEvent: "input.image.insert",
  });
  view.focus();
  return true;
}

async function rollbackImports(
  imported: readonly { mutation: AtomicAssetMutation }[],
  platform: AtomicPlatformServices,
): Promise<void> {
  if (!platform.undoAssetOperation) return;
  for (const { mutation } of [...imported].reverse()) {
    if (!mutation.operationId) continue;
    try {
      await platform.undoAssetOperation(mutation.operationId);
    } catch {
      // Preserve the original import error. The platform reports rollback conflicts separately.
    }
  }
}

function imageFiles(event: ClipboardEvent | DragEvent): File[] {
  const transfer = "clipboardData" in event ? event.clipboardData : event.dataTransfer;
  return Array.from(transfer?.files ?? []).filter((file) => file.type.startsWith("image/"));
}

const imageInputHandlers = EditorView.domEventHandlers({
  paste(event, view) {
    const files = imageFiles(event);
    if (!files.length) {
      const platform = view.state.facet(atomicPlatformServicesFacet);
      const advertisesImage = Array.from(event.clipboardData?.types ?? [])
        .some((type) => type.startsWith("image/"));
      if (!advertisesImage || !platform.readClipboardImage) return false;
      event.preventDefault();
      void platform.readClipboardImage().then((image) => image
        ? insertImageFiles(view, [new File([image.bytes], image.fileName, { type: "image/png" })])
        : false
      ).catch((error) => report(platform, errorMessage(error)));
      return true;
    }
    event.preventDefault();
    const randomized = files.map((file) => new File(
      [file],
      `${crypto.randomUUID()}.${file.name.split(".").pop()?.toLowerCase() || "png"}`,
      { type: file.type },
    ));
    void insertImageFiles(view, randomized).catch((error) =>
      report(view.state.facet(atomicPlatformServicesFacet), errorMessage(error))
    );
    return true;
  },
  dragover(event) {
    if (!imageFiles(event).length) return false;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    return true;
  },
  drop(event, view) {
    const files = imageFiles(event);
    if (!files.length) return false;
    event.preventDefault();
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
      view.state.selection.main.from;
    void insertImageFiles(view, files, position).catch((error) =>
      report(view.state.facet(atomicPlatformServicesFacet), errorMessage(error))
    );
    return true;
  },
});

const assetOperationHistory = ViewPlugin.fromClass(class {
  operations: TrackedAssetOperation[] = [];
  queue: Promise<void> = Promise.resolve();

  update(update: ViewUpdate): void {
    const undoing = update.transactions.some((transaction) => transaction.isUserEvent("undo"));
    const redoing = update.transactions.some((transaction) => transaction.isUserEvent("redo"));
    if (undoing || redoing) this.followMarkdownHistory(update, redoing);
    if (update.docChanged) {
      for (const operation of this.operations) {
        operation.from = update.changes.mapPos(operation.from, -1);
      }
    }
    for (const transaction of update.transactions) {
      for (const link of transaction.annotation(assetOperationAnnotation) ?? []) {
        this.operations.push({ ...link, applied: true });
      }
    }
    if (this.operations.length > MAX_TRACKED_OPERATIONS) {
      this.operations.splice(0, this.operations.length - MAX_TRACKED_OPERATIONS);
    }
  }

  followMarkdownHistory(update: ViewUpdate, redo: boolean): void {
    const candidates = redo ? this.operations : [...this.operations].reverse();
    const matched: TrackedAssetOperation[] = [];
    for (const operation of candidates) {
      if (operation.applied === redo) continue;
      const before = redo ? operation.beforeText : operation.afterText;
      const after = redo ? operation.afterText : operation.beforeText;
      if (update.startState.doc.sliceString(operation.from, operation.from + before.length) !== before) {
        continue;
      }
      if (!touches(update.changes, operation.from, operation.from + before.length)) continue;
      const mapped = update.changes.mapPos(operation.from, -1);
      if (update.state.doc.sliceString(mapped, mapped + after.length) !== after) continue;
      operation.applied = redo;
      matched.push(operation);
    }
    if (!matched.length) return;
    const platform = update.state.facet(atomicPlatformServicesFacet);
    const action = redo ? platform.redoAssetOperation : platform.undoAssetOperation;
    if (!action) return;
    this.queue = this.queue.then(async () => {
      for (const operation of matched) await action(operation.operationId);
    }).catch((error) => {
      for (const operation of matched) operation.applied = !redo;
      report(platform, errorMessage(error));
    });
  }
});

function touches(changes: ChangeDesc, from: number, to: number): boolean {
  let touched = false;
  changes.iterChangedRanges((fromA, toA) => {
    if (fromA <= to && toA >= from) touched = true;
  });
  return touched;
}

function markdownDestination(source: string): string {
  return /[\s()]/.test(source) ? `<${source}>` : source;
}

function escapeMarkdownAlt(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/]/g, "\\]");
}

function fileStem(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? "image";
  return name.replace(/\.[^.]+$/, "") || "image";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function report(platform: AtomicPlatformServices, message: string): false {
  platform.reportError?.(message);
  return false;
}

export function imageAssetEditing(): Extension {
  return [imageInputHandlers, assetOperationHistory];
}

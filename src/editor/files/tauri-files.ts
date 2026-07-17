import { resolveTauriInvoke } from "../sync/tauri-sync";

export interface OpenDocumentMetadata {
  documentId: string;
  path: string;
  encoding: string;
  bytes: number;
  chars: number;
  lines: number;
  revision: number;
  diskHash: string;
}

export interface DocumentChunk {
  fromChar: number;
  toChar: number;
  text: string;
  done: boolean;
}

export interface ExternalDocumentChange {
  documentId: string;
  path: string;
}

export type Unlisten = () => void;

const CHUNK_CHARS = 256 * 1024;

export function isDesktopRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function chooseAndOpenMarkdownFile(defaultPath?: string): Promise<
  OpenDocumentMetadata | undefined
> {
  if (!isDesktopRuntime()) return undefined;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const path = await open({
    multiple: false,
    directory: false,
    defaultPath,
    filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdown", "txt"] }],
  });
  if (!path) return undefined;

  return openMarkdownPath(path);
}

export async function chooseMarkdownPaths(defaultPath?: string): Promise<string[]> {
  if (!isDesktopRuntime()) return [];
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    multiple: true,
    directory: false,
    defaultPath,
    filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdown", "txt"] }],
  });
  return typeof selected === "string" ? [selected] : selected ?? [];
}

export async function chooseMarkdownDirectory(): Promise<string | undefined> {
  if (!isDesktopRuntime()) return undefined;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const path = await open({ multiple: false, directory: true });
  return typeof path === "string" ? path : undefined;
}

export async function openMarkdownPath(
  path: string,
  documentId = crypto.randomUUID(),
): Promise<OpenDocumentMetadata> {
  const invoke = await resolveRequiredInvoke();
  return invoke<OpenDocumentMetadata>("open_document", { documentId, path });
}

export async function streamDocumentChunks(
  metadata: OpenDocumentMetadata,
  onChunk: (chunk: DocumentChunk) => void | Promise<void>,
): Promise<void> {
  const invoke = await resolveRequiredInvoke();
  let fromChar = 0;

  while (true) {
    const chunk = await invoke<DocumentChunk>("read_document_chunk", {
      documentId: metadata.documentId,
      fromChar,
      maxChars: CHUNK_CHARS,
    });
    await onChunk(chunk);
    if (chunk.done) return;
    if (chunk.toChar <= fromChar) {
      throw new Error("Document chunk reader made no progress");
    }
    fromChar = chunk.toChar;
  }
}

export async function chooseMarkdownSavePath(
  currentPath?: string,
): Promise<string | undefined> {
  if (!isDesktopRuntime()) return undefined;
  if (currentPath) return currentPath;

  const { save } = await import("@tauri-apps/plugin-dialog");
  return (
    (await save({
      defaultPath: "未命名.md",
      filters: [{ name: "Markdown", extensions: ["md"] }],
    })) ?? undefined
  );
}

export async function saveDocument(documentId: string, path: string): Promise<void> {
  const invoke = await resolveRequiredInvoke();
  await invoke("save_document_atomic", { documentId, path });
}

export async function watchDocument(documentId: string, path: string): Promise<void> {
  const invoke = await resolveRequiredInvoke();
  await invoke("watch_document", { documentId, path });
}

export async function unwatchDocument(documentId: string): Promise<void> {
  const invoke = await resolveRequiredInvoke();
  await invoke("unwatch_document", { documentId });
}

export async function closeDocument(documentId: string): Promise<void> {
  const invoke = await resolveRequiredInvoke();
  await invoke("close_document", { documentId });
}

export async function relocateDocumentPath(
  documentId: string,
  oldPath: string,
  newPath: string,
): Promise<string | undefined> {
  const invoke = await resolveRequiredInvoke();
  return (
    (await invoke<string | null>("relocate_document_path", {
      documentId,
      oldPath,
      newPath,
    })) ?? undefined
  );
}

export async function listenForExternalDocumentChanges(
  callback: (payload: ExternalDocumentChange) => void,
): Promise<Unlisten> {
  if (!isDesktopRuntime()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen<ExternalDocumentChange>("document-external-change", (event) => {
    callback(event.payload);
  });
}

export async function listenForExternalOpenRequests(
  callback: (paths: string[]) => void,
): Promise<Unlisten> {
  if (!isDesktopRuntime()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen<string[]>("external-open-request", (event) => callback(event.payload));
}

export async function takeExternalOpenPaths(): Promise<string[]> {
  if (!isDesktopRuntime()) return [];
  const invoke = await resolveRequiredInvoke();
  return invoke<string[]>("take_external_open_paths");
}

export function fileNameFromPath(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

async function resolveRequiredInvoke() {
  const invoke = await resolveTauriInvoke();
  if (!invoke) throw new Error("Tauri runtime is not available");
  return invoke;
}

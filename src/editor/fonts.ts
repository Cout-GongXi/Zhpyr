import { shallowRef } from "vue";
import { isDesktopRuntime } from "./files/tauri-files";
import { resolveTauriInvoke } from "./sync/tauri-sync";

export interface ImportedFontMetadata {
  id: string;
  displayName: string;
  family: string;
  style: string;
  originalFileName: string;
  storedFileName: string;
  format: "ttf" | "otf";
}

export const importedEditorFonts = shallowRef<readonly ImportedFontMetadata[]>([]);

const registeredFaces = new Map<string, FontFace>();
const safeSystemFallback = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif';
const fontReadyEvent = "zphyr-editor-fonts-ready";

export const editorFontOptions = [
  { label: "系统默认", value: "system" },
  { label: "无衬线", value: "sans" },
  { label: "衬线", value: "serif" },
  { label: "等宽", value: "mono" },
] as const;

function importedFontId(value: string): string | null {
  const match = /^imported:([a-f\d]{64})$/i.exec(value);
  return match?.[1].toLowerCase() ?? null;
}

function importedCssFamily(id: string): string {
  return `ZphyrImported-${id}`;
}

export function editorFontStack(value: string): string {
  if (value === "sans") return `Inter, ui-sans-serif, ${safeSystemFallback}`;
  if (value === "serif") {
    return 'ui-serif, Charter, "Bitstream Charter", "Noto Serif SC", "Songti SC", serif';
  }
  if (value === "mono") {
    return 'ui-monospace, "SFMono-Regular", "Cascadia Code", Consolas, monospace';
  }
  const importedId = importedFontId(value);
  if (importedId) return `"${importedCssFamily(importedId)}", ${safeSystemFallback}`;
  if (value === "system" || !value.trim()) return safeSystemFallback;
  const family = value.trim().slice(0, 100).replace(/["\\;\r\n]/g, "");
  return family ? `"${family}", ${safeSystemFallback}` : safeSystemFallback;
}

export function importedFontAvailable(value: string): boolean {
  const id = importedFontId(value);
  return id === null || registeredFaces.has(id);
}

async function requiredInvoke() {
  const invoke = await resolveTauriInvoke();
  if (!invoke) throw new Error("字体管理仅在桌面端可用");
  return invoke;
}

async function registerFont(font: ImportedFontMetadata): Promise<void> {
  if (registeredFaces.has(font.id) || typeof FontFace === "undefined") return;
  const invoke = await requiredInvoke();
  const response = await invoke<ArrayBuffer | Uint8Array | number[]>("read_editor_font", {
    fontId: font.id,
  });
  const source = response instanceof ArrayBuffer
    ? new Uint8Array(response)
    : response instanceof Uint8Array
      ? response
      : Uint8Array.from(response);
  const bytes = new Uint8Array(source.byteLength);
  bytes.set(source);
  const face = new FontFace(importedCssFamily(font.id), bytes.buffer);
  await face.load();
  document.fonts.add(face);
  registeredFaces.set(font.id, face);
}

export async function refreshImportedFonts(): Promise<readonly ImportedFontMetadata[]> {
  if (!isDesktopRuntime()) {
    importedEditorFonts.value = [];
    return [];
  }
  const invoke = await requiredInvoke();
  const fonts = await invoke<ImportedFontMetadata[]>("list_editor_fonts");
  const ids = new Set(fonts.map((font) => font.id));
  for (const [id, face] of registeredFaces) {
    if (ids.has(id)) continue;
    document.fonts.delete(face);
    registeredFaces.delete(id);
  }
  const loaded: ImportedFontMetadata[] = [];
  for (const font of fonts) {
    try {
      await registerFont(font);
      loaded.push(font);
    } catch (error) {
      console.error(`Failed to load imported font ${font.originalFileName}`, error);
    }
  }
  importedEditorFonts.value = loaded;
  window.dispatchEvent(new CustomEvent(fontReadyEvent));
  return loaded;
}

export async function chooseAndImportEditorFonts(): Promise<readonly ImportedFontMetadata[]> {
  if (!isDesktopRuntime()) throw new Error("字体导入仅在桌面端可用");
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    title: "导入编辑字体",
    multiple: true,
    directory: false,
    filters: [{ name: "字体文件", extensions: ["ttf", "otf"] }],
  });
  const paths = typeof selected === "string" ? [selected] : selected ?? [];
  if (!paths.length) return [];
  const invoke = await requiredInvoke();
  const imported = await invoke<ImportedFontMetadata[]>("import_editor_fonts", { paths });
  await refreshImportedFonts();
  return imported;
}

export async function deleteImportedEditorFont(fontId: string): Promise<void> {
  const invoke = await requiredInvoke();
  await invoke("delete_editor_font", { fontId });
  await refreshImportedFonts();
}

export async function listenForImportedFontChanges(
  callback: () => void | Promise<void>,
): Promise<() => void> {
  if (!isDesktopRuntime()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen("editor-fonts-changed", () => void callback());
}

export function onEditorFontsReady(callback: () => void): () => void {
  window.addEventListener(fontReadyEvent, callback);
  return () => window.removeEventListener(fontReadyEvent, callback);
}

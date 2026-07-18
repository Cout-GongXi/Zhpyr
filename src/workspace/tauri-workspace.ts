import { isDesktopRuntime } from "../editor/files/tauri-files";
import { resolveTauriInvoke } from "../editor/sync/tauri-sync";

export interface WorkspaceRoot {
  path: string;
  name: string;
}

export interface WorkspaceNode {
  name: string;
  path: string;
  parentPath: string;
  isDirectory: boolean;
  isMarkdown: boolean;
}

export interface WorkspaceTreeEvent {
  kind: "create" | "remove" | "rename" | "modify";
  path: string;
  parentPath: string;
  oldPath?: string;
  oldParentPath?: string;
  isDirectory?: boolean;
}

export type UnlistenWorkspace = () => void;

export function workspaceDialogTitle(languages?: readonly string[]): string {
  const preferred = languages ?? (typeof navigator === "undefined" ? [] : navigator.languages);
  const language = preferred[0] ?? "en";
  if (/^zh(?:-(?:hant|tw|hk|mo))(?:-|$)/i.test(language)) return "選擇工作目錄";
  if (/^zh(?:-|$)/i.test(language)) return "选择工作目录";
  return "Select Workspace Folder";
}

export async function chooseWorkspaceRoot(): Promise<WorkspaceRoot | undefined> {
  if (!isDesktopRuntime()) return undefined;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const path = await open({
    title: workspaceDialogTitle(),
    multiple: false,
    directory: true,
  });
  if (!path) return undefined;
  return setWorkspaceRoot(path);
}

export async function setWorkspaceRoot(path: string): Promise<WorkspaceRoot> {
  const invoke = await requiredInvoke();
  return invoke<WorkspaceRoot>("set_workspace_root", { path });
}

export async function listWorkspaceDirectory(
  path?: string,
): Promise<WorkspaceNode[]> {
  const invoke = await requiredInvoke();
  return invoke<WorkspaceNode[]>("list_workspace_directory", { path });
}

export async function createWorkspaceFile(
  parent: string,
  name: string,
): Promise<WorkspaceNode> {
  const invoke = await requiredInvoke();
  return invoke<WorkspaceNode>("create_workspace_file", { parent, name });
}

export async function createWorkspaceDirectory(
  parent: string,
  name: string,
): Promise<WorkspaceNode> {
  const invoke = await requiredInvoke();
  return invoke<WorkspaceNode>("create_workspace_directory", { parent, name });
}

export async function renameWorkspaceEntry(
  path: string,
  newName: string,
): Promise<WorkspaceNode> {
  const invoke = await requiredInvoke();
  return invoke<WorkspaceNode>("rename_workspace_entry", { path, newName });
}

export async function moveWorkspaceEntry(
  path: string,
  targetDirectory: string,
): Promise<WorkspaceNode> {
  const invoke = await requiredInvoke();
  return invoke<WorkspaceNode>("move_workspace_entry", { path, targetDirectory });
}

export async function deleteWorkspaceEntry(path: string): Promise<void> {
  const invoke = await requiredInvoke();
  await invoke("delete_workspace_entry", { path });
}

export async function revealWorkspaceEntry(path: string): Promise<void> {
  const invoke = await requiredInvoke();
  await invoke("reveal_workspace_entry", { path });
}

export async function duplicateWorkspaceFile(path: string): Promise<WorkspaceNode> {
  const invoke = await requiredInvoke();
  return invoke<WorkspaceNode>("duplicate_workspace_file", { path });
}

export async function openWorkspaceEntryDefault(path: string): Promise<void> {
  const invoke = await requiredInvoke();
  await invoke("open_workspace_entry_default", { path });
}

export async function showWorkspaceEntryProperties(path: string): Promise<void> {
  const invoke = await requiredInvoke();
  await invoke("show_workspace_entry_properties", { path });
}

export async function copyWorkspacePath(path: string): Promise<void> {
  if (!isDesktopRuntime()) throw new Error("Tauri runtime is not available");
  const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
  await writeText(path);
}

export async function openWorkspaceWindow(
  workspaceRoot: string,
  openFile?: string,
): Promise<void> {
  if (!isDesktopRuntime()) throw new Error("Tauri runtime is not available");
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const label = `zphyr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const query = new URLSearchParams({ workspaceRoot });
  if (openFile) query.set("openFile", openFile);
  const child = new WebviewWindow(label, {
    url: `/?${query.toString()}`,
    title: "Zphyr",
    width: 1100,
    height: 760,
    minHeight: 420,
  });
  await new Promise<void>((resolve, reject) => {
    void child.once("tauri://created", () => resolve());
    void child.once<string>("tauri://error", (event) => reject(new Error(event.payload)));
  });
}

export async function listenForWorkspaceTreeEvents(
  callback: (event: WorkspaceTreeEvent) => void,
): Promise<UnlistenWorkspace> {
  if (!isDesktopRuntime()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen<WorkspaceTreeEvent>("workspace-tree-event", (event) => {
    callback(event.payload);
  });
}

async function requiredInvoke() {
  const invoke = await resolveTauriInvoke();
  if (!invoke) throw new Error("Tauri runtime is not available");
  return invoke;
}

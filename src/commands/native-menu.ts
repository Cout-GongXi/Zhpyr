import type { SidebarView } from "../stores/ui";
import type { ThemeId } from "../theme";
import { resolveTauriInvoke } from "../editor/sync/tauri-sync";

export interface AppMenuState {
  hasDocument: boolean;
  hasPath: boolean;
  hasSelection: boolean;
  hasImage: boolean;
  editable: boolean;
  canUndo: boolean;
  canRedo: boolean;
  sidebarVisible: boolean;
  sidebarView: SidebarView;
  editorMode: "wysiwyg" | "source";
  themeId: ThemeId;
  recentFiles: string[];
}

export async function syncNativeMenuState(state: AppMenuState): Promise<void> {
  const invoke = await resolveTauriInvoke();
  if (invoke) await invoke("sync_app_menu_state", { state });
}

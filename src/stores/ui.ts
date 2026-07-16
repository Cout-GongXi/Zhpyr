import { defineStore } from "pinia";
import { ref } from "vue";
import type { EditorMode } from "../editor/create-editor";
import type { OutlineItem } from "../editor/typora-mode/outline";
import type { ThemeId } from "../theme";
import type { DocumentTab } from "../session/models";

export type SidebarTab = "files" | "outline";

export const SIDEBAR_MIN_WIDTH = 180;
export const SIDEBAR_MAX_WIDTH = 480;
export const SIDEBAR_DEFAULT_WIDTH = 240;

const SIDEBAR_WIDTH_STORAGE_KEY = "zzyphyr.sidebarWidth";
const NARROW_SIDEBAR_QUERY = "(max-width: 760px)";

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_DEFAULT_WIDTH;
  return Math.min(
    SIDEBAR_MAX_WIDTH,
    Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)),
  );
}

function initialSidebarWidth(): number {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    return stored === null ? SIDEBAR_DEFAULT_WIDTH : clampSidebarWidth(Number(stored));
  } catch {
    return SIDEBAR_DEFAULT_WIDTH;
  }
}

function initiallyShowSidebar(): boolean {
  return (
    typeof window === "undefined" ||
    !window.matchMedia?.(NARROW_SIDEBAR_QUERY).matches
  );
}

export const useUiStore = defineStore("ui", () => {
  const activeTitle = ref("未命名.md");
  const isDirty = ref(false);
  const statusText = ref("就绪");
  const activeEncoding = ref("UTF-8");
  const activeCharacterCount = ref(0);
  const hasExternalChange = ref(false);
  const outlineItems = ref<OutlineItem[]>([]);
  const activeOutlineId = ref<string | null>(null);
  const themeId = ref<ThemeId>("light");
  const editorMode = ref<EditorMode>("typora");
  const sidebarVisible = ref(initiallyShowSidebar());
  const sidebarWidth = ref(initialSidebarWidth());
  const sidebarTab = ref<SidebarTab>("files");
  const workspaceRoot = ref<string | null>(null);
  const expandedDirectories = ref<string[]>([]);
  const selectedTreePath = ref<string | null>(null);
  const documentTabs = ref<DocumentTab[]>([]);
  const activeTabId = ref<string | null>(null);
  const fontFamily = ref("system");
  const restoreLastSession = ref(true);
  const defaultOpenDirectory = ref<string | null>(null);
  const settingsVisible = ref(false);

  function toggleTheme(): void {
    themeId.value = themeId.value === "light" ? "dark" : "light";
  }

  function toggleEditorMode(): void {
    editorMode.value = editorMode.value === "typora" ? "source" : "typora";
  }

  function toggleSidebar(): void {
    sidebarVisible.value = !sidebarVisible.value;
  }

  function closeSidebar(): void {
    sidebarVisible.value = false;
  }

  function setSidebarWidth(width: number, persist = false): void {
    sidebarWidth.value = clampSidebarWidth(width);
    if (!persist) return;
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth.value));
    } catch {
      // Persistence is optional in restricted webviews.
    }
  }

  function setDocumentTabs(tabs: readonly DocumentTab[], activeId: string | null): void {
    documentTabs.value = tabs.map((tab) => ({ ...tab }));
    activeTabId.value = activeId;
    const active = documentTabs.value.find((tab) => tab.id === activeId);
    if (!active) return;
    activeTitle.value = active.title;
    activeEncoding.value = active.encoding;
    isDirty.value = active.dirty;
    hasExternalChange.value = active.externalConflict;
  }

  function openSettings(): void {
    settingsVisible.value = true;
  }

  function closeSettings(): void {
    settingsVisible.value = false;
  }

  function setStartupBehavior(behavior: "restore" | "new"): void {
    restoreLastSession.value = behavior === "restore";
  }

  return {
    activeTitle,
    isDirty,
    statusText,
    activeEncoding,
    activeCharacterCount,
    hasExternalChange,
    outlineItems,
    activeOutlineId,
    themeId,
    editorMode,
    sidebarVisible,
    sidebarWidth,
    sidebarTab,
    workspaceRoot,
    expandedDirectories,
    selectedTreePath,
    documentTabs,
    activeTabId,
    fontFamily,
    restoreLastSession,
    defaultOpenDirectory,
    settingsVisible,
    toggleTheme,
    toggleEditorMode,
    toggleSidebar,
    closeSidebar,
    setSidebarWidth,
    setDocumentTabs,
    openSettings,
    closeSettings,
    setStartupBehavior,
  };
});

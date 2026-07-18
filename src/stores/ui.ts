import { defineStore } from "pinia";
import { computed, ref } from "vue";
import type { EditorMode } from "../editor/core/create-editor";
import type { ColorMode, DarkThemeId, LightThemeId } from "../theme";
import type { DocumentTab } from "../session/models";

export const SIDEBAR_MIN_WIDTH = 180;
export const SIDEBAR_MAX_WIDTH = 480;
export const SIDEBAR_DEFAULT_WIDTH = 240;
export const SETTINGS_MIN_WIDTH = 600;
export const SETTINGS_MIN_HEIGHT = 420;
export const SETTINGS_DEFAULT_WIDTH = 720;
export const SETTINGS_DEFAULT_HEIGHT = 540;

export type StartupBehavior =
  | "specific-directory"
  | "new-file"
  | "last-workspace-files"
  | "last-file";
export type SidebarView = "files" | "outline" | "search";

const SIDEBAR_WIDTH_STORAGE_KEY = "zzyphyr.sidebarWidth";
const SETTINGS_SIZE_STORAGE_KEY = "zzyphyr.settingsSize";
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

function initialSettingsSize(): { width: number; height: number } {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SETTINGS_SIZE_STORAGE_KEY) ?? "null") as {
      width?: unknown;
      height?: unknown;
    } | null;
    return {
      width: Math.max(SETTINGS_MIN_WIDTH, Number(parsed?.width) || SETTINGS_DEFAULT_WIDTH),
      height: Math.max(SETTINGS_MIN_HEIGHT, Number(parsed?.height) || SETTINGS_DEFAULT_HEIGHT),
    };
  } catch {
    return { width: SETTINGS_DEFAULT_WIDTH, height: SETTINGS_DEFAULT_HEIGHT };
  }
}

export const useUiStore = defineStore("ui", () => {
  const activeTitle = ref("未命名.md");
  const isDirty = ref(false);
  const statusText = ref("就绪");
  const activeEncoding = ref("UTF-8");
  const activeCharacterCount = ref(0);
  const hasExternalChange = ref(false);
  const colorMode = ref<ColorMode>("light");
  const lightThemeId = ref<LightThemeId>("paper");
  const darkThemeId = ref<DarkThemeId>("catppuccin-macchiato");
  const themeId = computed(() =>
    colorMode.value === "light" ? lightThemeId.value : darkThemeId.value,
  );
  const editorMode = ref<EditorMode>("wysiwyg");
  const sidebarVisible = ref(initiallyShowSidebar());
  const sidebarView = ref<SidebarView>("files");
  const sidebarWidth = ref(initialSidebarWidth());
  const workspaceRoot = ref<string | null>(null);
  const expandedDirectories = ref<string[]>([]);
  const selectedTreePath = ref<string | null>(null);
  const documentTabs = ref<DocumentTab[]>([]);
  const activeTabId = ref<string | null>(null);
  const recentFiles = ref<string[]>([]);
  const fontFamily = ref("system");
  const fontSize = ref(17);
  const documentZoom = ref(100);
  const enableModWheelZoom = ref(false);
  const startupBehavior = ref<StartupBehavior>("last-workspace-files");
  const startupDirectory = ref<string | null>(null);
  const showSidebarOnStartup = ref(initiallyShowSidebar());
  const autoSaveOnTabSwitch = ref(false);
  const autoSaveOnWindowBlur = ref(false);
  const settingsVisible = ref(false);
  const storedSettingsSize = initialSettingsSize();
  const settingsWidth = ref(storedSettingsSize.width);
  const settingsHeight = ref(storedSettingsSize.height);

  function toggleTheme(): void {
    colorMode.value = colorMode.value === "light" ? "dark" : "light";
  }

  function toggleEditorMode(): void {
    editorMode.value = editorMode.value === "wysiwyg" ? "source" : "wysiwyg";
  }

  function toggleSidebar(): void {
    sidebarVisible.value = !sidebarVisible.value;
  }

  function showSidebarView(view: SidebarView): void {
    sidebarView.value = view;
    sidebarVisible.value = true;
  }

  function rememberRecentFile(path: string): void {
    recentFiles.value = [path, ...recentFiles.value.filter((entry) => entry !== path)].slice(0, 10);
  }

  function forgetRecentFile(path: string): void {
    recentFiles.value = recentFiles.value.filter((entry) => entry !== path);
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
    if (!active) {
      activeTitle.value = "Zphyr";
      activeEncoding.value = "UTF-8";
      isDirty.value = false;
      hasExternalChange.value = false;
      return;
    }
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

  function setSettingsSize(width: number, height: number, persist = false): void {
    settingsWidth.value = Math.max(SETTINGS_MIN_WIDTH, Math.round(width));
    settingsHeight.value = Math.max(SETTINGS_MIN_HEIGHT, Math.round(height));
    if (!persist) return;
    try {
      window.localStorage.setItem(
        SETTINGS_SIZE_STORAGE_KEY,
        JSON.stringify({ width: settingsWidth.value, height: settingsHeight.value }),
      );
    } catch {
      // Persistence is optional in restricted webviews.
    }
  }

  return {
    activeTitle,
    isDirty,
    statusText,
    activeEncoding,
    activeCharacterCount,
    hasExternalChange,
    themeId,
    colorMode,
    lightThemeId,
    darkThemeId,
    editorMode,
    sidebarVisible,
    sidebarView,
    sidebarWidth,
    workspaceRoot,
    expandedDirectories,
    selectedTreePath,
    documentTabs,
    activeTabId,
    recentFiles,
    fontFamily,
    fontSize,
    documentZoom,
    enableModWheelZoom,
    startupBehavior,
    startupDirectory,
    showSidebarOnStartup,
    autoSaveOnTabSwitch,
    autoSaveOnWindowBlur,
    settingsVisible,
    settingsWidth,
    settingsHeight,
    toggleTheme,
    toggleEditorMode,
    toggleSidebar,
    showSidebarView,
    rememberRecentFile,
    forgetRecentFile,
    closeSidebar,
    setSidebarWidth,
    setDocumentTabs,
    openSettings,
    closeSettings,
    setSettingsSize,
  };
});

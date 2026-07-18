import type { EditorMode } from "../editor/core/create-editor";
import {
  isDarkThemeId,
  isLightThemeId,
  type ColorMode,
  type DarkThemeId,
  type LightThemeId,
} from "../theme";
import type { SidebarView, StartupBehavior } from "../stores/ui";

export type DocumentLoadingState = "idle" | "streaming" | "restoring" | "error";

export interface DocumentTab {
  id: string;
  documentId: string;
  title: string;
  path: string | null;
  encoding: string;
  dirty: boolean;
  externalConflict: boolean;
  loading: DocumentLoadingState;
}

export interface PersistedDraftReference {
  tabId: string;
  documentId: string;
  draftId: string;
  diskHash: string | null;
}

export interface PersistedTab {
  id: string;
  documentId: string;
  title: string;
  path: string | null;
  encoding: string;
  dirty: boolean;
  selectionAnchor: number;
  selectionHead: number;
  documentAnchor: number;
}

export interface PersistedUiSettings {
  colorMode: ColorMode;
  lightTheme: LightThemeId;
  darkTheme: DarkThemeId;
  fontFamily: string;
  fontSize: number;
  documentZoom: number;
  enableModWheelZoom: boolean;
  defaultEditorMode: EditorMode;
  sidebarVisible: boolean;
  sidebarView: SidebarView;
  recentFiles: string[];
  showSidebarOnStartup: boolean;
  startupBehavior: StartupBehavior;
  startupDirectory: string | null;
  autoSaveOnTabSwitch: boolean;
  autoSaveOnWindowBlur: boolean;
}

export interface PersistedAppSession {
  schemaVersion: number;
  workspace: string | null;
  tabs: PersistedTab[];
  tabOrder: string[];
  activeTabId: string | null;
  ui: PersistedUiSettings;
  drafts: PersistedDraftReference[];
}

export const APP_SESSION_SCHEMA_VERSION = 5;

const LEGACY_LIGHT_THEME_MAP: Record<string, LightThemeId> = {
  paper: "paper",
  "github-light": "github-light",
  newsprint: "editorial",
};

const LEGACY_DARK_THEME_MAP: Record<string, DarkThemeId> = {
  graphite: "github-dark",
  night: "catppuccin-macchiato",
  ocean: "midnight-ink",
};

interface V2UiSettings {
  theme: "light" | "dark";
  fontFamily: string;
  defaultEditorMode: "wysiwyg" | "source";
  sidebarVisible: boolean;
  restoreLastSession: boolean;
  defaultOpenDirectory?: string | null;
}

interface V1UiSettings extends Omit<V2UiSettings, "defaultEditorMode"> {
  defaultEditorMode: "typora" | "source";
}

interface LegacySession {
  schemaVersion: 1 | 2;
  workspace: string | null;
  tabs: PersistedTab[];
  tabOrder: string[];
  activeTabId: string | null;
  ui: V1UiSettings | V2UiSettings;
  drafts: PersistedDraftReference[];
}

function hasSessionShape(session: Partial<PersistedAppSession> | Partial<LegacySession>): boolean {
  return (
    (session.workspace === null || typeof session.workspace === "string") &&
    Array.isArray(session.tabs) &&
    Array.isArray(session.tabOrder) &&
    (session.activeTabId === null || typeof session.activeTabId === "string") &&
    Array.isArray(session.drafts) &&
    !!session.ui &&
    typeof session.ui === "object"
  );
}

export function isPersistedAppSession(value: unknown): value is PersistedAppSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<PersistedAppSession>;
  if (session.schemaVersion !== APP_SESSION_SCHEMA_VERSION || !hasSessionShape(session)) return false;
  const ui = session.ui;
  return !!ui &&
    (ui.defaultEditorMode === "wysiwyg" || ui.defaultEditorMode === "source") &&
    (ui.colorMode === "light" || ui.colorMode === "dark") &&
    isLightThemeId(ui.lightTheme) &&
    isDarkThemeId(ui.darkTheme) &&
    typeof ui.fontFamily === "string" &&
    typeof ui.fontSize === "number" &&
    typeof ui.documentZoom === "number" &&
    typeof ui.enableModWheelZoom === "boolean" &&
    typeof ui.sidebarVisible === "boolean" &&
    ["files", "outline", "search"].includes(ui.sidebarView) &&
    Array.isArray(ui.recentFiles) && ui.recentFiles.every((path) => typeof path === "string") &&
    typeof ui.showSidebarOnStartup === "boolean" &&
    ["specific-directory", "new-file", "last-workspace-files", "last-file"].includes(ui.startupBehavior) &&
    (ui.startupDirectory === null || typeof ui.startupDirectory === "string") &&
    typeof ui.autoSaveOnTabSwitch === "boolean" &&
    typeof ui.autoSaveOnWindowBlur === "boolean";
}

export function migratePersistedAppSession(value: unknown): PersistedAppSession | null {
  if (isPersistedAppSession(value)) return value;
  if (!value || typeof value !== "object") return null;
  const previous = value as Partial<PersistedAppSession> & { ui?: Record<string, unknown> };
  if ((previous.schemaVersion === 3 || previous.schemaVersion === 4) && hasSessionShape(previous)) {
    const lightTheme = LEGACY_LIGHT_THEME_MAP[String(previous.ui?.lightTheme ?? "")] ?? "paper";
    const darkTheme = LEGACY_DARK_THEME_MAP[String(previous.ui?.darkTheme ?? "")] ?? "catppuccin-macchiato";
    const migrated = {
      ...previous,
      schemaVersion: APP_SESSION_SCHEMA_VERSION,
      ui: { ...previous.ui, lightTheme, darkTheme, sidebarView: "files", recentFiles: [] },
    };
    return isPersistedAppSession(migrated) ? migrated : null;
  }
  const legacy = value as Partial<LegacySession>;
  if (!hasSessionShape(legacy) || (legacy.schemaVersion !== 1 && legacy.schemaVersion !== 2)) return null;
  const legacyUi = legacy.ui as V1UiSettings | V2UiSettings;
  const mode = legacyUi.defaultEditorMode === "typora" ? "wysiwyg" : legacyUi.defaultEditorMode;
  if (mode !== "wysiwyg" && mode !== "source") return null;
  const colorMode: ColorMode = legacyUi.theme === "dark" ? "dark" : "light";
  return {
    schemaVersion: APP_SESSION_SCHEMA_VERSION,
    workspace: legacy.workspace ?? null,
    tabs: legacy.tabs ?? [],
    tabOrder: legacy.tabOrder ?? [],
    activeTabId: legacy.activeTabId ?? null,
    drafts: legacy.drafts ?? [],
    ui: {
      colorMode,
      lightTheme: "paper",
      darkTheme: "catppuccin-macchiato",
      fontFamily: typeof legacyUi.fontFamily === "string" ? legacyUi.fontFamily : "system",
      fontSize: 17,
      documentZoom: 100,
      enableModWheelZoom: false,
      defaultEditorMode: mode,
      sidebarVisible: Boolean(legacyUi.sidebarVisible),
      sidebarView: "files",
      recentFiles: [],
      showSidebarOnStartup: Boolean(legacyUi.sidebarVisible),
      startupBehavior: legacyUi.restoreLastSession ? "last-workspace-files" : "new-file",
      startupDirectory: legacyUi.defaultOpenDirectory ?? null,
      autoSaveOnTabSwitch: false,
      autoSaveOnWindowBlur: false,
    },
  };
}

export function emptyPersistedAppSession(ui: PersistedUiSettings): PersistedAppSession {
  return {
    schemaVersion: APP_SESSION_SCHEMA_VERSION,
    workspace: null,
    tabs: [],
    tabOrder: [],
    activeTabId: null,
    ui,
    drafts: [],
  };
}

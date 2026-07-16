import type { EditorMode } from "../editor/create-editor";
import type { ThemeId } from "../theme";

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
  theme: ThemeId;
  fontFamily: string;
  defaultEditorMode: EditorMode;
  sidebarVisible: boolean;
  restoreLastSession: boolean;
  /** Optional to preserve sessions written before this preference existed. */
  defaultOpenDirectory?: string | null;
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

export const APP_SESSION_SCHEMA_VERSION = 1;

export function isPersistedAppSession(value: unknown): value is PersistedAppSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<PersistedAppSession>;
  return session.schemaVersion === APP_SESSION_SCHEMA_VERSION &&
    (session.workspace === null || typeof session.workspace === "string") &&
    Array.isArray(session.tabs) &&
    Array.isArray(session.tabOrder) &&
    (session.activeTabId === null || typeof session.activeTabId === "string") &&
    Array.isArray(session.drafts) &&
    !!session.ui &&
    typeof session.ui === "object";
}

export function emptyPersistedAppSession(
  ui: PersistedUiSettings,
): PersistedAppSession {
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

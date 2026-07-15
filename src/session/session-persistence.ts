import type { DocumentSessionManager } from "./document-session-manager";
import {
  APP_SESSION_SCHEMA_VERSION,
  isPersistedAppSession,
  type PersistedAppSession,
  type PersistedUiSettings,
} from "./models";
import {
  loadAppSession,
  saveAppSession,
  saveDocumentDraft,
} from "./tauri-session";

export interface CapturedDocumentSessions {
  tabs: ReturnType<DocumentSessionManager["persistedTabs"]>;
  tabOrder: string[];
  activeTabId: string | null;
}

export function captureDocumentSessions(
  manager: DocumentSessionManager,
): CapturedDocumentSessions {
  return {
    tabs: manager.persistedTabs(),
    tabOrder: manager.tabOrder(),
    activeTabId: manager.activeTabId(),
  };
}

export async function persistDocumentSessions(
  manager: DocumentSessionManager,
  workspace: string | null,
  ui: PersistedUiSettings,
  captured = captureDocumentSessions(manager),
): Promise<PersistedAppSession> {
  await manager.flushAll();
  const drafts = [];
  for (const tab of captured.tabs) {
    if (!tab.dirty) continue;
    const draftId = `draft-${tab.id.replace(/[^A-Za-z0-9_-]/g, "_")}`;
    const diskHash = await saveDocumentDraft(tab.documentId, draftId);
    drafts.push({
      tabId: tab.id,
      documentId: tab.documentId,
      draftId,
      diskHash,
    });
  }
  const session: PersistedAppSession = {
    schemaVersion: APP_SESSION_SCHEMA_VERSION,
    workspace,
    tabs: captured.tabs,
    tabOrder: captured.tabOrder,
    activeTabId: captured.activeTabId,
    ui,
    drafts,
  };
  await saveAppSession(session);
  return session;
}

export async function readPersistedDocumentSessions(): Promise<PersistedAppSession | null> {
  const value = await loadAppSession();
  return isPersistedAppSession(value) ? value : null;
}

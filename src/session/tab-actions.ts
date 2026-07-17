import type { DocumentTab } from "./models";
import type { WorkspaceMenuAction } from "../workspace/context-menu";

export type TabCloseAction = "close" | "close-right" | "close-all";
export type TabMenuAction = WorkspaceMenuAction | TabCloseAction;
export type BatchCloseResult = "closed" | "cancelled" | "save-failed";
export type BatchCloseDecision = "save-all" | "discard-all" | "cancel";

export function tabIdsForCloseAction(
  tabs: readonly DocumentTab[],
  tabId: string,
  action: TabCloseAction,
): string[] {
  const index = tabs.findIndex((tab) => tab.id === tabId);
  if (index < 0) return [];
  if (action === "close") return [tabId];
  if (action === "close-right") return tabs.slice(index + 1).map((tab) => tab.id);
  return tabs.map((tab) => tab.id);
}

export async function executeBatchClose(
  tabIds: readonly string[],
  dirtyTabIds: ReadonlySet<string>,
  decision: BatchCloseDecision,
  handlers: {
    save(tabId: string): Promise<boolean>;
    close(tabId: string): Promise<void>;
  },
): Promise<BatchCloseResult> {
  if (decision === "cancel") return "cancelled";
  if (decision === "save-all") {
    for (const tabId of tabIds) {
      if (dirtyTabIds.has(tabId) && !await handlers.save(tabId)) return "save-failed";
    }
  }
  for (const tabId of tabIds) await handlers.close(tabId);
  return "closed";
}

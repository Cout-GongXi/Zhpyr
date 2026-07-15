import type { DocumentSnapshot } from "../editor/sync/types";
import { resolveTauriInvoke } from "../editor/sync/tauri-sync";
import type { PersistedAppSession } from "./models";

export async function saveAppSession(session: PersistedAppSession): Promise<void> {
  const invoke = await requiredInvoke();
  await invoke("save_app_session", { session });
}

export async function loadAppSession(): Promise<unknown | null> {
  const invoke = await requiredInvoke();
  return invoke<unknown | null>("load_app_session");
}

export async function saveDocumentDraft(
  documentId: string,
  draftId: string,
): Promise<string | null> {
  const invoke = await requiredInvoke();
  return invoke<string | null>("save_document_draft", { documentId, draftId });
}

export async function restoreDocumentDraft(
  documentId: string,
  draftId: string,
  path: string | null,
): Promise<DocumentSnapshot> {
  const invoke = await requiredInvoke();
  return invoke<DocumentSnapshot>("restore_document_draft", { documentId, draftId, path });
}

export async function deleteDocumentDraft(draftId: string): Promise<void> {
  const invoke = await requiredInvoke();
  await invoke("delete_document_draft", { draftId });
}

async function requiredInvoke() {
  const invoke = await resolveTauriInvoke();
  if (!invoke) throw new Error("Tauri runtime is not available");
  return invoke;
}

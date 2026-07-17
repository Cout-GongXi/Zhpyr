import type { EditorMode } from "../editor/core/create-editor";
import { resolveTauriInvoke } from "../editor/sync/tauri-sync";

export interface DocumentHandoff {
  token: string;
  sourceWindow: string;
  documentId: string;
  title: string;
  path: string | null;
  encoding: string;
  dirty: boolean;
  selectionAnchor: number;
  selectionHead: number;
  documentAnchor: number;
  editorMode: EditorMode;
  revision: number;
  chars: number;
  lines: number;
}

async function invokeRequired() {
  const invoke = await resolveTauriInvoke();
  if (!invoke) throw new Error("Tauri runtime is unavailable");
  return invoke;
}

export async function registerDocumentHandoff(handoff: DocumentHandoff): Promise<void> {
  const invoke = await invokeRequired();
  await invoke("register_document_handoff", { handoff });
}

export async function claimDocumentHandoff(token: string): Promise<DocumentHandoff> {
  const invoke = await invokeRequired();
  return invoke<DocumentHandoff>("claim_document_handoff", { token });
}

export async function cancelDocumentHandoff(token: string): Promise<void> {
  const invoke = await invokeRequired();
  await invoke("cancel_document_handoff", { token });
}

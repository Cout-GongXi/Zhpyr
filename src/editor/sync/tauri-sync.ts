import type { ViewUpdate } from "@codemirror/view";
import { EditBatcher } from "./edit-batcher";
import type {
  DocumentSnapshot,
  DocumentSync,
  SyncState,
  TextEdit,
} from "./types";

interface CreateDocumentSyncOptions {
  documentId: string;
  initialText: string;
  initializeDocument?: boolean;
  initialRevision?: number;
  onSyncStateChange?: (state: SyncState) => void;
}

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export async function createDocumentSync({
  documentId,
  initialText,
  initializeDocument = true,
  initialRevision = 0,
  onSyncStateChange,
}: CreateDocumentSyncOptions): Promise<DocumentSync> {
  const invoke = await resolveTauriInvoke();
  if (!invoke) {
    onSyncStateChange?.("浏览器预览");
    return noOpDocumentSync;
  }

  if (initializeDocument) {
    await invoke("initialize_document", {
      documentId,
      content: initialText,
    });
  }
  onSyncStateChange?.("已同步");

  const batcher = new EditBatcher({
    initialRevision,
    delayMs: 32,
    async send(edits: TextEdit[]) {
      onSyncStateChange?.("同步中");
      await applyWithRevisionRecovery(invoke, documentId, edits);
      onSyncStateChange?.("已同步");
    },
    onError(error) {
      console.error("Document mirror sync failed", error);
      onSyncStateChange?.("同步失败");
    },
  });

  return {
    push(update) {
      batcher.push(update);
    },
    flush() {
      return batcher.flush();
    },
    dispose() {
      return batcher.flush();
    },
  };
}

export async function applyWithRevisionRecovery(
  invoke: Invoke,
  documentId: string,
  edits: TextEdit[],
): Promise<void> {
  try {
    await invoke<number>("apply_text_edits", { documentId, edits });
    return;
  } catch (initialError) {
    const snapshot = await invoke<DocumentSnapshot>("get_document_snapshot", {
      documentId,
    });
    const revisions = edits.map((edit) => edit.revision);
    const firstRevision = Math.min(...revisions);
    const lastRevision = Math.max(...revisions);

    // The command may have succeeded and only its response was lost.
    if (snapshot.revision >= lastRevision) return;

    // A multi-revision batch may have been partially committed. Only replay
    // revisions the backend has not acknowledged yet.
    if (snapshot.revision >= firstRevision - 1) {
      const remaining = edits.filter((edit) => edit.revision > snapshot.revision);
      await invoke<number>("apply_text_edits", { documentId, edits: remaining });
      return;
    }

    throw initialError;
  }
}

export async function resolveTauriInvoke(): Promise<Invoke | undefined> {
  if (!("__TAURI_INTERNALS__" in window)) return undefined;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke as Invoke;
}

const noOpDocumentSync: DocumentSync = {
  push(_update: ViewUpdate) {},
  async flush() {},
  async dispose() {},
};

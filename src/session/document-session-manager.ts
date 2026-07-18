import type { EditorState } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import {
  createEditorState,
  documentLoad,
  setEditorMode as reconfigureEditorMode,
  setEditorStateEditable,
  setEditorStateDocumentContext,
  setEditorStateMode,
  setEditorTheme,
  type EditorMode,
} from "../editor/core/create-editor";
import { withoutHistory } from "../editor/core/transactions";
import type { DocumentSync } from "../editor/sync/types";
import { setEditorStateTheme } from "../editor/theme";
import {
  atomicDocumentContextFacet,
  type AtomicOutlineSnapshot,
} from "@zphyr/atomic-editor";
import type { ThemeId } from "../theme";
import type { DocumentTab, PersistedTab } from "./models";

export interface DocumentSession {
  tab: DocumentTab;
  state: EditorState;
  sync: DocumentSync | null;
  documentAnchor: number;
}

export interface AddDocumentSessionOptions {
  tab: DocumentTab;
  document: string;
  themeId: ThemeId;
  editorMode: EditorMode;
  editable?: boolean;
  sync?: DocumentSync | null;
  /** Stream large documents in lightweight source mode, then enable Atomic. */
  deferPreview?: boolean;
}

export type CloseDecision = "save" | "discard" | "cancel";
export type CloseResult = "closed" | "needs-confirmation" | "cancelled" | "not-found";

export interface DocumentSessionManagerOptions {
  onTabsChange?: (tabs: readonly DocumentTab[], activeTabId: string | null) => void;
  onDocumentContentChange?: (session: DocumentSession) => void;
  onEditorUpdate?: (update: ViewUpdate) => void;
  onOutlineChange?: (snapshot: AtomicOutlineSnapshot) => void;
  onSave?: (session: DocumentSession) => Promise<boolean>;
  onCloseDocument?: (documentId: string) => Promise<void>;
}

export class DocumentSessionManager {
  private readonly sessions = new Map<string, DocumentSession>();
  private order: string[] = [];
  private activeId: string | null = null;

  constructor(
    private readonly view: EditorView,
    private readonly options: DocumentSessionManagerOptions = {},
  ) {}

  add(options: AddDocumentSessionOptions): DocumentSession {
    const normalizedPath = options.tab.path ? normalizeDocumentPath(options.tab.path) : null;
    const duplicate = normalizedPath ? this.findByNormalizedPath(normalizedPath) : null;
    if (duplicate) {
      this.switchTo(duplicate.tab.id);
      return duplicate;
    }

    if (this.sessions.has(options.tab.id)) {
      throw new Error(`document tab already exists: ${options.tab.id}`);
    }

    const tab: DocumentTab = { ...options.tab, path: normalizedPath };
    const session = {
      tab,
      state: null as unknown as EditorState,
      sync: options.sync ?? null,
      documentAnchor: 0,
    } satisfies DocumentSession;

    session.state = createEditorState({
      document: options.document,
      editable: options.editable,
      documentId: tab.documentId,
      documentPath: tab.path ?? undefined,
      themeId: options.themeId,
      editorMode: options.deferPreview ? "source" : options.editorMode,
      onOutlineChange: this.options.onOutlineChange,
      onDocumentChange: (update) => this.handleDocumentChange(tab.id, update),
      onEditorUpdate: this.options.onEditorUpdate,
    });

    this.sessions.set(tab.id, session);
    this.order.push(tab.id);
    this.switchTo(tab.id);
    return session;
  }

  attachSync(tabId: string, sync: DocumentSync): void {
    const session = this.require(tabId);
    session.sync = sync;
  }

  switchTo(tabId: string): boolean {
    const target = this.sessions.get(tabId);
    if (!target) return false;
    // EditorView#setState is intentionally reused across tabs. If an async
    // view callback ever leaves its DOM/state pair out of sync, selecting the
    // already-active tab must still repair the binding rather than no-op.
    if (this.activeId === tabId && this.isViewBoundTo(target)) {
      this.emitTabs();
      return true;
    }

    if (this.activeId !== tabId) this.captureActiveState();
    this.activeId = tabId;
    this.view.setState(target.state);
    if (!this.isViewBoundTo(target)) {
      throw new Error(`editor state belongs to a different document: ${target.tab.documentId}`);
    }
    target.state = this.view.state;
    const anchor = Math.min(target.documentAnchor, target.state.doc.length);
    this.view.dispatch({
      effects: EditorView.scrollIntoView(anchor, { y: "start" }),
      annotations: withoutHistory,
    });
    this.view.requestMeasure();
    this.emitTabs();
    return true;
  }

  async close(tabId: string, decision?: CloseDecision): Promise<CloseResult> {
    const session = this.sessions.get(tabId);
    if (!session) return "not-found";
    if (session.tab.dirty && decision === undefined) return "needs-confirmation";
    if (decision === "cancel") return "cancelled";
    if (session.tab.dirty && decision === "save") {
      const saved = await this.options.onSave?.(session);
      if (!saved) return "cancelled";
    }

    await session.sync?.dispose();
    await this.options.onCloseDocument?.(session.tab.documentId);
    const index = this.order.indexOf(tabId);
    this.sessions.delete(tabId);
    this.order = this.order.filter((id) => id !== tabId);

    if (this.activeId === tabId) {
      this.activeId = null;
      const replacement = this.order[Math.min(index, this.order.length - 1)] ?? null;
      if (replacement) this.switchTo(replacement);
    }
    this.emitTabs();
    return "closed";
  }

  detach(tabId: string): boolean {
    const session = this.sessions.get(tabId);
    if (!session) return false;
    const index = this.order.indexOf(tabId);
    this.sessions.delete(tabId);
    this.order = this.order.filter((id) => id !== tabId);
    if (this.activeId === tabId) {
      this.activeId = null;
      const replacement = this.order[Math.min(index, this.order.length - 1)] ?? null;
      if (replacement) this.switchTo(replacement);
    }
    this.emitTabs();
    return true;
  }

  markSaved(tabId: string, path?: string, encoding = "UTF-8"): void {
    const session = this.require(tabId);
    session.tab.dirty = false;
    session.tab.externalConflict = false;
    session.tab.encoding = encoding;
    if (path) this.relocate(tabId, path);
    this.emitTabs();
  }

  markConflictByDocumentId(documentId: string): boolean {
    const session = this.findByDocumentId(documentId);
    if (!session) return false;
    session.tab.externalConflict = true;
    this.emitTabs();
    return true;
  }

  relocate(tabId: string, path: string): void {
    const session = this.require(tabId);
    const normalized = normalizeDocumentPath(path);
    session.tab.path = normalized;
    session.tab.title = fileName(normalized);
    session.state = setEditorStateDocumentContext(
      this.activeId === tabId ? this.view.state : session.state,
      session.tab.documentId,
      normalized,
    );
    if (this.activeId === tabId) {
      this.view.setState(session.state);
      session.state = this.view.state;
      this.view.dispatch({
        effects: EditorView.scrollIntoView(session.documentAnchor, { y: "start" }),
        annotations: withoutHistory,
      });
    }
    this.emitTabs();
  }

  markDeleted(path: string): void {
    const normalized = normalizeDocumentPath(path);
    for (const session of this.sessions.values()) {
      if (
        session.tab.path === normalized ||
        session.tab.path?.startsWith(`${normalized}/`)
      ) {
        session.tab.externalConflict = true;
      }
    }
    this.emitTabs();
  }

  setTheme(theme: ThemeId): void {
    this.captureActiveState();
    const active = this.activeId ? this.sessions.get(this.activeId) : null;
    for (const session of this.sessions.values()) {
      if (session === active) continue;
      session.state = setEditorStateTheme(session.state, theme);
    }
    if (!active) return;
    if (!this.isViewBoundTo(active)) {
      active.state = setEditorStateTheme(active.state, theme);
      this.view.setState(active.state);
    }
    setEditorTheme(this.view, theme);
    active.state = this.view.state;
    this.view.requestMeasure();
  }

  setEditorMode(mode: EditorMode): void {
    this.captureActiveState();
    const active = this.activeId ? this.sessions.get(this.activeId) : null;
    for (const session of this.sessions.values()) {
      if (session === active) continue;
      session.state = setEditorStateMode(session.state, mode);
    }
    if (!active) return;

    if (!this.isViewBoundTo(active)) {
      active.state = setEditorStateMode(active.state, mode);
      this.view.setState(active.state);
    } else {
      reconfigureEditorMode(this.view, mode);
      active.state = this.view.state;
    }
    this.view.requestMeasure();
  }

  setLoading(tabId: string, loading: DocumentTab["loading"]): void {
    this.require(tabId).tab.loading = loading;
    this.emitTabs();
  }

  restorePosition(tabId: string, anchor: number, head: number, documentAnchor: number): void {
    const session = this.require(tabId);
    const length = session.state.doc.length;
    session.state = session.state.update({
      selection: {
        anchor: Math.min(Math.max(0, anchor), length),
        head: Math.min(Math.max(0, head), length),
      },
      annotations: withoutHistory,
    }).state;
    session.documentAnchor = Math.min(Math.max(0, documentAnchor), length);
    if (this.activeId === tabId) {
      this.view.setState(session.state);
      session.state = this.view.state;
      this.view.dispatch({
        effects: EditorView.scrollIntoView(session.documentAnchor, { y: "start" }),
        annotations: withoutHistory,
      });
    }
  }

  appendChunk(tabId: string, text: string): void {
    if (!text) return;
    const session = this.require(tabId);
    const state = this.activeId === tabId ? this.view.state : session.state;
    const transaction = state.update({
      changes: { from: state.doc.length, insert: text },
      annotations: [documentLoad.of(true), withoutHistory],
    });
    session.state = transaction.state;
    if (this.activeId === tabId) this.view.dispatch(transaction);
  }

  finishLoading(tabId: string, mode: EditorMode): void {
    const session = this.require(tabId);
    const state = this.activeId === tabId ? this.view.state : session.state;
    session.state = setEditorStateEditable(setEditorStateMode(state, mode), true);
    session.tab.loading = "idle";
    if (this.activeId === tabId) {
      this.view.setState(session.state);
      session.state = this.view.state;
      this.view.requestMeasure();
    }
    this.emitTabs();
  }

  orderedTabs(): DocumentTab[] {
    return this.order.flatMap((id) => {
      const session = this.sessions.get(id);
      return session ? [{ ...session.tab }] : [];
    });
  }

  activeSession(): DocumentSession | null {
    if (!this.activeId) return null;
    const session = this.sessions.get(this.activeId) ?? null;
    if (session && this.isViewBoundTo(session) && this.view.state !== session.state) {
      session.state = this.view.state;
    }
    return session;
  }

  session(tabId: string): DocumentSession | null {
    const session = this.sessions.get(tabId) ?? null;
    if (session && this.activeId === tabId && this.isViewBoundTo(session)) {
      session.state = this.view.state;
    }
    return session;
  }

  persistedTabs(): PersistedTab[] {
    this.captureActiveState();
    return this.order.flatMap((id) => {
      const session = this.sessions.get(id);
      if (!session) return [];
      const selection = session.state.selection.main;
      return [{
        id: session.tab.id,
        documentId: session.tab.documentId,
        title: session.tab.title,
        path: session.tab.path,
        encoding: session.tab.encoding,
        dirty: session.tab.dirty,
        selectionAnchor: selection.anchor,
        selectionHead: selection.head,
        documentAnchor: session.documentAnchor,
      }];
    });
  }

  tabOrder(): string[] {
    return [...this.order];
  }

  activeTabId(): string | null {
    return this.activeId;
  }

  async flushAll(): Promise<void> {
    for (const session of this.sessions.values()) {
      await session.sync?.flush();
    }
  }

  async dispose(closeBackend = false): Promise<void> {
    this.captureActiveState();
    for (const session of this.sessions.values()) {
      await session.sync?.dispose();
      if (closeBackend) await this.options.onCloseDocument?.(session.tab.documentId);
    }
    this.sessions.clear();
    this.order = [];
    this.activeId = null;
  }

  private handleDocumentChange(tabId: string, update: ViewUpdate): void {
    const session = this.sessions.get(tabId);
    if (!session) return;
    // A state carries its document identity. Never let a delayed view update
    // from another tab mutate this session's state, dirty flag, or Rope sync.
    if (
      this.activeId !== tabId ||
      this.view.state !== update.state ||
      update.state.facet(atomicDocumentContextFacet).documentId !== session.tab.documentId
    ) return;
    session.state = update.state;
    const becameDirty = !session.tab.dirty;
    session.tab.dirty = true;
    session.sync?.push(update);
    this.options.onDocumentContentChange?.(session);
    if (becameDirty) this.emitTabs();
  }

  private captureActiveState(): void {
    const active = this.activeId ? this.sessions.get(this.activeId) : null;
    if (!active) return;
    // Do not poison the saved tab state when an obsolete callback has left the
    // shared view displaying another document. switchTo() will restore the
    // correct immutable state before this tab is used again.
    if (!this.isViewBoundTo(active)) return;
    active.state = this.view.state;
    active.documentAnchor = this.view.visibleRanges[0]?.from ?? this.view.viewport.from;
  }

  private restoreActiveState(): void {
    const active = this.activeId ? this.sessions.get(this.activeId) : null;
    if (!active) return;
    this.view.setState(active.state);
    active.state = this.view.state;
    this.view.requestMeasure();
  }

  private findByNormalizedPath(path: string): DocumentSession | null {
    for (const session of this.sessions.values()) {
      if (session.tab.path === path) return session;
    }
    return null;
  }

  private findByDocumentId(documentId: string): DocumentSession | null {
    for (const session of this.sessions.values()) {
      if (session.tab.documentId === documentId) return session;
    }
    return null;
  }

  private require(tabId: string): DocumentSession {
    const session = this.sessions.get(tabId);
    if (!session) throw new Error(`document tab not found: ${tabId}`);
    return session;
  }

  private isViewBoundTo(session: DocumentSession): boolean {
    return this.view.state.facet(atomicDocumentContextFacet).documentId === session.tab.documentId;
  }

  private emitTabs(): void {
    this.options.onTabsChange?.(this.orderedTabs(), this.activeId);
  }
}

export function normalizeDocumentPath(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[A-Za-z]:\//.test(normalized)
    ? normalized[0].toLowerCase() + normalized.slice(1).toLowerCase()
    : normalized;
}

function fileName(path: string): string {
  return path.split("/").filter(Boolean).at(-1) ?? path;
}

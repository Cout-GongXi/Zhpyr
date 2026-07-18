<script setup lang="ts">
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from "vue";
import { EditorView } from "@codemirror/view";
import {
  atomicDocumentContextFacet,
  atomicPlatformServicesFacet,
  scrollToAtomicOutlineItem,
  chooseAndInsertImages,
  type AtomicOutlineItem,
  type AtomicOutlineSnapshot,
} from "@zphyr/atomic-editor";
import { redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import { NButton } from "naive-ui";
import SidebarPanel from "./SidebarPanel.vue";
import {
  createEditor,
  createEditorState,
} from "../editor/core/create-editor";
import {
  chooseMarkdownPaths,
  chooseMarkdownSavePath,
  closeDocument,
  fileNameFromPath,
  isDesktopRuntime,
  listenForExternalDocumentChanges,
  listenForExternalOpenRequests,
  openMarkdownPath,
  saveDocument,
  streamDocumentChunks,
  relocateDocumentPath,
  unwatchDocument,
  watchDocument,
  type ExternalDocumentChange,
  type OpenDocumentMetadata,
  type Unlisten,
  takeExternalOpenPaths,
} from "../editor/files/tauri-files";
import { createDocumentSync } from "../editor/sync/tauri-sync";
import type { SyncState } from "../editor/sync/types";
import { useUiStore } from "../stores/ui";
import {
  copyWorkspacePath,
  createWorkspaceDirectory,
  createWorkspaceFile,
  deleteWorkspaceEntry,
  duplicateWorkspaceFile,
  listWorkspaceDirectory,
  openWorkspaceWindow,
  renameWorkspaceEntry,
  revealWorkspaceEntry,
  setWorkspaceRoot,
  showWorkspaceEntryProperties,
  type WorkspaceTreeEvent,
} from "../workspace/tauri-workspace";
import { workspaceNodeFromFilePath, type WorkspaceMenuAction } from "../workspace/context-menu";
import {
  DocumentSessionManager,
  normalizeDocumentPath,
  type DocumentSession,
} from "../session/document-session-manager";
import {
  captureDocumentSessions,
  persistDocumentSessions,
  readPersistedDocumentSessions,
} from "../session/session-persistence";
import { restoreDocumentDraft } from "../session/tauri-session";
import type {
  DocumentTab,
  PersistedDraftReference,
  PersistedTab,
} from "../session/models";
import {
  APP_COMMANDS,
  appCommands,
  commandFromKeyboardEvent,
  type AppCommandId,
  type AppCommandPayload,
} from "../commands/registry";
import {
  changeHeadingLevel,
  insertBlock,
  insertTable,
  selectAll,
  setHeading,
  toggleInline,
  toggleLinePrefix,
} from "../editor/markdown-commands";
import { copySelectionAs, pastePlainText } from "../editor/clipboard-commands";
import { isThemeId, themeDefinition } from "../theme";
import { syncNativeMenuState } from "../commands/native-menu";
import { requestAppInput } from "../ui/input-dialog";
import { chooseUi, confirmUi, messageUi } from "../ui/feedback";
import { listenForNativeDrops } from "../editor/atomic-platform";
import { onEditorFontsReady } from "../editor/fonts";
import {
  cancelDocumentHandoff,
  claimDocumentHandoff,
  registerDocumentHandoff,
  type DocumentHandoff,
} from "../session/window-handoff";
import {
  executeBatchClose,
  tabIdsForCloseAction,
  type BatchCloseDecision,
  type BatchCloseResult,
  type TabMenuAction,
} from "../session/tab-actions";

const host = useTemplateRef<HTMLDivElement>("host");
const pane = useTemplateRef<HTMLElement>("pane");
const editorView = shallowRef<EditorView>();
const outlineItems = shallowRef<readonly AtomicOutlineItem[]>([]);
const activeOutlineId = shallowRef<string | null>(null);
const searchQuery = ref("");
const searchResults = shallowRef<readonly { from: number; to: number; line: number; preview: string }[]>([]);
let currentDocumentId = "welcome";
let currentPath: string | undefined;
let sessionManager: DocumentSessionManager | undefined;
let busy = false;
let unlistenExternalChanges: Unlisten | undefined;
let unlistenExternalOpen: Unlisten | undefined;
let unlistenNativeCommands: Unlisten | undefined;
let unlistenImageDrops: Unlisten | undefined;
let disposeFontReady: (() => void) | undefined;
const commandDisposers: Array<() => void> = [];
const ui = useUiStore();
const scrollActivityTimers = new Map<HTMLElement, number>();
let editorScrollRecoveryTimer = 0;
let resizePointerId: number | undefined;
let resizeStartX = 0;
let resizeStartWidth = 0;
let pendingSidebarWidth: number | undefined;
let resizeFrame = 0;
let sessionPersistenceTimer = 0;
let nativeMenuTimer = 0;
let lastNativeMenuState = "";
let sessionPersistenceQueue: Promise<unknown> = Promise.resolve();
let autoSaveQueue: Promise<unknown> = Promise.resolve();
let isShuttingDown = false;
const NARROW_SIDEBAR_QUERY = "(max-width: 760px)";

function handleNarrowContentPointerDown(event: PointerEvent): void {
  if (!ui.sidebarVisible || !window.matchMedia?.(NARROW_SIDEBAR_QUERY).matches) return;
  if (event.target instanceof Element && event.target.closest(".outline-sidebar")) return;
  ui.closeSidebar();
}

watch(
  () => ui.themeId,
  async (themeId) => {
    sessionManager?.setTheme(themeId);
    await nextTick();
    requestEditorLayoutMeasure();
  },
);

watch(
  () => [ui.fontFamily, ui.fontSize, ui.documentZoom],
  async () => {
    await nextTick();
    requestEditorLayoutMeasure();
  },
);

watch(
  () => ui.editorMode,
  (mode) => {
    sessionManager?.setEditorMode(mode);
  },
);

watch(
  () => ui.sidebarVisible,
  async () => {
    await nextTick();
    requestEditorLayoutMeasure();
  },
);

watch(
  () => [
    ui.workspaceRoot,
    ui.colorMode,
    ui.lightThemeId,
    ui.darkThemeId,
    ui.themeId,
    ui.fontFamily,
    ui.fontSize,
    ui.documentZoom,
    ui.enableModWheelZoom,
    ui.editorMode,
    ui.sidebarVisible,
    ui.sidebarView,
    ui.recentFiles,
    ui.showSidebarOnStartup,
    ui.startupBehavior,
    ui.startupDirectory,
    ui.autoSaveOnTabSwitch,
    ui.autoSaveOnWindowBlur,
  ],
  () => scheduleSessionPersistence(),
);

watch(
  () => [ui.sidebarVisible, ui.sidebarView, ui.editorMode, ui.themeId, ui.activeTabId, ui.recentFiles] as const,
  () => scheduleNativeMenuSync(),
  { deep: true },
);

function scheduleNativeMenuSync(): void {
  if (!isDesktopRuntime()) return;
  if (nativeMenuTimer) window.clearTimeout(nativeMenuTimer);
  nativeMenuTimer = window.setTimeout(() => {
    nativeMenuTimer = 0;
    const view = editorView.value;
    const session = sessionManager?.activeSession();
    const line = view?.state.doc.lineAt(view.state.selection.main.head).text ?? "";
    const state = {
      hasDocument: Boolean(session),
      hasPath: Boolean(session?.tab.path),
      hasSelection: Boolean(view && !view.state.selection.main.empty),
      hasImage: Boolean(view && /!\[[^\]]*\]\([^)]+\)/.test(line)),
      editable: Boolean(view && !view.state.readOnly && session),
      canUndo: Boolean(view && undoDepth(view.state) > 0),
      canRedo: Boolean(view && redoDepth(view.state) > 0),
      sidebarVisible: ui.sidebarVisible,
      sidebarView: ui.sidebarView,
      editorMode: ui.editorMode,
      themeId: ui.themeId,
      recentFiles: [...ui.recentFiles],
    };
    const signature = JSON.stringify(state);
    if (signature === lastNativeMenuState) return;
    lastNativeMenuState = signature;
    void syncNativeMenuState(state).catch((error) => console.error("Failed to sync native menu", error));
  }, 60);
}

function scheduleSessionPersistence(delay = 1_200): void {
  if (!isDesktopRuntime() || isShuttingDown) return;
  if (sessionPersistenceTimer) window.clearTimeout(sessionPersistenceTimer);
  sessionPersistenceTimer = window.setTimeout(() => {
    sessionPersistenceTimer = 0;
    void queueSessionPersistence().catch((error) => {
      console.error("Failed to persist app session", error);
    });
  }, delay);
}

function queueSessionPersistence(): Promise<unknown> {
  const manager = sessionManager;
  if (!manager || !isDesktopRuntime()) {
    return sessionPersistenceQueue;
  }
  const captured = captureDocumentSessions(manager);
  const workspace = ui.workspaceRoot;
  const settings = {
    colorMode: ui.colorMode,
    lightTheme: ui.lightThemeId,
    darkTheme: ui.darkThemeId,
    fontFamily: ui.fontFamily,
    fontSize: ui.fontSize,
    documentZoom: ui.documentZoom,
    enableModWheelZoom: ui.enableModWheelZoom,
    defaultEditorMode: ui.editorMode,
    sidebarVisible: ui.sidebarVisible,
    sidebarView: ui.sidebarView,
    recentFiles: ui.recentFiles,
    showSidebarOnStartup: ui.showSidebarOnStartup,
    startupBehavior: ui.startupBehavior,
    startupDirectory: ui.startupDirectory,
    autoSaveOnTabSwitch: ui.autoSaveOnTabSwitch,
    autoSaveOnWindowBlur: ui.autoSaveOnWindowBlur,
  };
  sessionPersistenceQueue = sessionPersistenceQueue
    .catch(() => undefined)
    .then(() => persistDocumentSessions(manager, workspace, settings, captured));
  return sessionPersistenceQueue;
}

function handleScrollActivity(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  // CodeMirror already measures ordinary scrolling. Forcing another measure
  // every frame can turn a fast wheel gesture into a long main-thread task on
  // slower WebViews. After scrolling settles, only recover when the rendered
  // viewport genuinely leaves an unpainted strip inside the scroller.
  if (event.isTrusted && target === editorView.value?.scrollDOM) {
    if (editorScrollRecoveryTimer) window.clearTimeout(editorScrollRecoveryTimer);
    editorScrollRecoveryTimer = window.setTimeout(() => {
      editorScrollRecoveryTimer = 0;
      const view = editorView.value;
      if (!view || target !== view.scrollDOM) return;
      const scrollerRect = target.getBoundingClientRect();
      const contentRect = view.contentDOM.getBoundingClientRect();
      const probeX = Math.min(scrollerRect.right - 2, contentRect.left + 8);
      const renderedAt = (y: number): boolean => {
        const element = document.elementFromPoint(probeX, y);
        return Boolean(element && element !== view.contentDOM && view.contentDOM.contains(element));
      };
      const missingTop = view.viewport.from > 0 && !renderedAt(scrollerRect.top + 2);
      const missingBottom = view.viewport.to < view.state.doc.length
        && !renderedAt(scrollerRect.bottom - 2);
      if (missingTop || missingBottom) target.dispatchEvent(new Event("scroll"));
    }, 80);
  }
  target.classList.add("is-scrolling");
  const existing = scrollActivityTimers.get(target);
  if (existing !== undefined) window.clearTimeout(existing);
  scrollActivityTimers.set(
    target,
    window.setTimeout(() => {
      target.classList.remove("is-scrolling");
      scrollActivityTimers.delete(target);
    }, 800),
  );
}

function requestEditorLayoutMeasure(): void {
  editorView.value?.requestMeasure();
}

function updateOutline(snapshot: AtomicOutlineSnapshot): void {
  outlineItems.value = snapshot.items;
  activeOutlineId.value = snapshot.activeId;
}

function selectOutlineItem(item: AtomicOutlineItem): void {
  if (editorView.value) scrollToAtomicOutlineItem(editorView.value, item);
}

function applyPendingSidebarWidth(): void {
  resizeFrame = 0;
  if (pendingSidebarWidth === undefined) return;
  ui.setSidebarWidth(pendingSidebarWidth);
  pendingSidebarWidth = undefined;
}

function handleSidebarResizeStart(event: PointerEvent): void {
  if (event.button !== 0 || resizePointerId !== undefined) return;
  resizePointerId = event.pointerId;
  resizeStartX = event.clientX;
  resizeStartWidth = ui.sidebarWidth;
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  pane.value?.classList.add("is-resizing-sidebar");
  event.preventDefault();
}

function handleSidebarResizeMove(event: PointerEvent): void {
  if (event.pointerId !== resizePointerId) return;
  pendingSidebarWidth = resizeStartWidth + event.clientX - resizeStartX;
  if (!resizeFrame) resizeFrame = window.requestAnimationFrame(applyPendingSidebarWidth);
}

function finishSidebarResize(event: PointerEvent): void {
  if (event.pointerId !== resizePointerId) return;
  if (resizeFrame) {
    window.cancelAnimationFrame(resizeFrame);
    resizeFrame = 0;
  }
  applyPendingSidebarWidth();
  ui.setSidebarWidth(ui.sidebarWidth, true);
  if (
    event.currentTarget instanceof HTMLElement &&
    event.currentTarget.hasPointerCapture(event.pointerId)
  ) {
    event.currentTarget.releasePointerCapture(event.pointerId);
  }
  resizePointerId = undefined;
  pane.value?.classList.remove("is-resizing-sidebar");
  requestEditorLayoutMeasure();
}

function handleSidebarResizeKeydown(event: KeyboardEvent): void {
  const direction =
    event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
  if (!direction) return;
  event.preventDefault();
  ui.setSidebarWidth(ui.sidebarWidth + direction * (event.shiftKey ? 40 : 10), true);
  requestEditorLayoutMeasure();
}

function reportSyncState(state: SyncState): void {
  ui.statusText = state;
}

function handleAssetError(event: Event): void {
  ui.statusText = (event as CustomEvent<string>).detail || "图片文件操作失败";
}

async function initializeWelcome(): Promise<void> {
  const sync = await createDocumentSync({
    documentId: currentDocumentId,
    initialText: "",
    onSyncStateChange: reportSyncState,
  });
  sessionManager?.add({
    tab: {
      id: "welcome",
      documentId: currentDocumentId,
      title: "未命名.md",
      path: null,
      encoding: "UTF-8",
      dirty: false,
      externalConflict: false,
      loading: "idle",
    },
    document: "",
    themeId: ui.themeId,
    editorMode: ui.editorMode,
    sync,
  });
  syncActiveSession();
  editorView.value?.focus();
}

async function restoreConfiguredSession(): Promise<boolean> {
  if (!isDesktopRuntime()) return false;
  const persisted = await readPersistedDocumentSessions();
  if (!persisted) return false;

  ui.colorMode = persisted.ui.colorMode;
  ui.lightThemeId = persisted.ui.lightTheme;
  ui.darkThemeId = persisted.ui.darkTheme;
  ui.fontFamily = persisted.ui.fontFamily;
  ui.fontSize = persisted.ui.fontSize;
  ui.documentZoom = persisted.ui.documentZoom;
  ui.enableModWheelZoom = persisted.ui.enableModWheelZoom;
  ui.editorMode = persisted.ui.defaultEditorMode;
  ui.showSidebarOnStartup = persisted.ui.showSidebarOnStartup;
  ui.sidebarVisible = persisted.ui.showSidebarOnStartup;
  ui.sidebarView = persisted.ui.sidebarView;
  ui.recentFiles = [...persisted.ui.recentFiles];
  ui.startupBehavior = persisted.ui.startupBehavior;
  ui.startupDirectory = persisted.ui.startupDirectory;
  ui.autoSaveOnTabSwitch = persisted.ui.autoSaveOnTabSwitch;
  ui.autoSaveOnWindowBlur = persisted.ui.autoSaveOnWindowBlur;

  if (ui.startupBehavior === "new-file") return false;
  if (ui.startupBehavior === "specific-directory") {
    ui.workspaceRoot = ui.startupDirectory;
    return false;
  }
  if (persisted.tabs.length === 0) return false;
  ui.workspaceRoot = ui.startupBehavior === "last-workspace-files" ? persisted.workspace : null;

  const tabsById = new Map(persisted.tabs.map((tab) => [tab.id, tab]));
  const draftsByTab = new Map(persisted.drafts.map((draft) => [draft.tabId, draft]));
  const order = ui.startupBehavior === "last-file"
    ? [persisted.activeTabId ?? persisted.tabOrder.at(-1)].filter((id): id is string => Boolean(id))
    : persisted.tabOrder;
  for (const tabId of order) {
    const tab = tabsById.get(tabId);
    if (!tab) continue;
    await restorePersistedTab(tab, draftsByTab.get(tabId));
  }
  if (persisted.activeTabId && order.includes(persisted.activeTabId)) await activateTab(persisted.activeTabId, false);
  return sessionManager?.tabOrder().length !== 0;
}

async function restorePersistedTab(
  tab: PersistedTab,
  draft: PersistedDraftReference | undefined,
): Promise<void> {
  let metadata: OpenDocumentMetadata | null = null;
  let conflict = false;
  try {
    if (draft) {
      let currentHash: string | null = null;
      let currentFileExists = false;
      if (tab.path) {
        try {
          const disk = await openMarkdownPath(tab.path, tab.documentId);
          currentHash = disk.diskHash;
          currentFileExists = true;
        } catch {
          conflict = true;
        }
      }
      const snapshot = await restoreDocumentDraft(tab.documentId, draft.draftId, tab.path);
      conflict ||= Boolean(tab.path) && (
        !currentFileExists || draft.diskHash !== currentHash
      );
      metadata = {
        documentId: tab.documentId,
        path: tab.path ?? "",
        encoding: tab.encoding,
        bytes: 0,
        chars: snapshot.chars,
        lines: snapshot.lines,
        revision: snapshot.revision,
        diskHash: currentHash ?? "",
      };
    } else if (tab.path) {
      metadata = await openMarkdownPath(tab.path, tab.documentId);
    }
  } catch (error) {
    console.error("Failed to restore persisted document", error);
    conflict = true;
  }

  if (!metadata) {
    const sync = await createDocumentSync({
      documentId: tab.documentId,
      initialText: "",
      onSyncStateChange: reportSyncState,
    });
    sessionManager?.add({
      tab: {
        id: tab.id,
        documentId: tab.documentId,
        title: tab.title,
        path: tab.path,
        encoding: tab.encoding,
        dirty: tab.dirty,
        externalConflict: true,
        loading: "error",
      },
      document: "",
      themeId: ui.themeId,
      editorMode: ui.editorMode,
      sync,
    });
    return;
  }

  const sync = await createDocumentSync({
    documentId: tab.documentId,
    initialText: "",
    initializeDocument: false,
    initialRevision: metadata.revision,
    onSyncStateChange: reportSyncState,
  });
  sessionManager?.add({
    tab: {
      id: tab.id,
      documentId: tab.documentId,
      title: tab.title,
      path: tab.path,
      encoding: tab.encoding,
      dirty: tab.dirty,
      externalConflict: conflict,
      loading: "restoring",
    },
    document: "",
    editable: false,
    deferPreview: true,
    themeId: ui.themeId,
    editorMode: ui.editorMode,
    sync,
  });
  await streamDocumentChunks(metadata, (chunk) => {
    sessionManager?.appendChunk(tab.id, chunk.text);
  });
  sessionManager?.finishLoading(tab.id, ui.editorMode);
  sessionManager?.restorePosition(
    tab.id,
    tab.selectionAnchor,
    tab.selectionHead,
    tab.documentAnchor,
  );
  if (tab.path && !conflict) await watchDocument(tab.documentId, tab.path);
}

function syncActiveSession(): void {
  const session = sessionManager?.activeSession();
  currentDocumentId = session?.tab.documentId ?? "welcome";
  currentPath = session?.tab.path ?? undefined;
  ui.activeCharacterCount = session?.state.doc.length ?? 0;
  updateDocumentSearch(searchQuery.value);
}

async function autoSaveSession(session: DocumentSession): Promise<boolean> {
  if (!session.tab.dirty) return true;
  if (!session.tab.path) {
    const saved = await saveSession(session, false);
    if (saved) return true;
    await queueSessionPersistence();
    ui.statusText = "尚未写入本地文件，已保留恢复草稿";
    return false;
  }
  if (session.tab.externalConflict) {
    ui.statusText = "检测到外部修改，已保留恢复草稿";
    await queueSessionPersistence();
    return false;
  }
  const savedDocument = session.state.doc;
  try {
    await session.sync?.flush();
    await saveDocument(session.tab.documentId, session.tab.path);
    if (session.state.doc === savedDocument) sessionManager?.markSaved(session.tab.id, session.tab.path, "UTF-8");
    ui.statusText = session.state.doc === savedDocument ? "已自动保存" : "已保存较早版本，仍有未保存修改";
    return true;
  } catch (error) {
    console.error("Automatic save failed", error);
    ui.statusText = "自动保存失败，已保留恢复草稿";
    messageUi("error", "自动保存失败，修改仍保留在恢复草稿中");
    await queueSessionPersistence();
    return false;
  }
}

function enqueueAutoSave(session: DocumentSession): Promise<unknown> {
  autoSaveQueue = autoSaveQueue.catch(() => undefined).then(() => autoSaveSession(session));
  return autoSaveQueue;
}

async function activateTab(tabId: string, autoSave = true): Promise<void> {
  const current = sessionManager?.activeSession();
  if (autoSave && ui.autoSaveOnTabSwitch && current && current.tab.id !== tabId) {
    await enqueueAutoSave(current);
  }
  if (!sessionManager?.switchTo(tabId)) return;
  syncActiveSession();
  editorView.value?.focus();
}

function handleWindowBlur(): void {
  const session = sessionManager?.activeSession();
  if (ui.autoSaveOnWindowBlur && session) void enqueueAutoSave(session);
}

function handleDocumentWheel(event: WheelEvent): void {
  if (!ui.enableModWheelZoom || (!event.metaKey && !event.ctrlKey)) return;
  event.preventDefault();
  const direction = event.deltaY > 0 ? -10 : 10;
  ui.documentZoom = Math.min(200, Math.max(50, ui.documentZoom + direction));
  requestEditorLayoutMeasure();
}

async function newFile(): Promise<void> {
  const documentId = crypto.randomUUID();
  const tabId = crypto.randomUUID();
  const sync = await createDocumentSync({
    documentId,
    initialText: "",
    onSyncStateChange: reportSyncState,
  });
  sessionManager?.add({
    tab: {
      id: tabId,
      documentId,
      title: "未命名.md",
      path: null,
      encoding: "UTF-8",
      dirty: false,
      externalConflict: false,
      loading: "idle",
    },
    document: "",
    themeId: ui.themeId,
    editorMode: ui.editorMode,
    sync,
  });
  syncActiveSession();
  editorView.value?.focus();
}

async function openFile(): Promise<void> {
  if (busy) return;
  if (!isDesktopRuntime()) {
    ui.statusText = "文件操作仅在桌面端可用";
    return;
  }
  try {
    const paths = await chooseMarkdownPaths(ui.startupDirectory ?? undefined);
    if (!paths.length) return;
    await openMarkdownPaths(paths);
  } catch (error) {
    console.error("Failed to open document", error);
    ui.statusText = "打开失败";
  } finally {
    busy = false;
  }
}

async function replacePristineUntitledIfNeeded(): Promise<void> {
  const candidates = ui.documentTabs.filter((tab) => {
    if (tab.path || tab.dirty || tab.loading !== "idle") return false;
    return sessionManager?.session(tab.id)?.state.doc.length === 0;
  });
  if (candidates.length !== 1) return;
  await sessionManager?.close(candidates[0].id, "discard");
  syncActiveSession();
}

async function openMarkdownPaths(paths: readonly string[]): Promise<void> {
  const markdownPaths = paths.filter((path) => /\.(?:md|markdown)$/i.test(path));
  if (!markdownPaths.length) return;
  await replacePristineUntitledIfNeeded();
  for (const path of markdownPaths) await openWorkspaceMarkdown(path);
}

async function openWorkspaceMarkdown(path: string): Promise<boolean> {
  if (busy) return false;
  const existing = ui.documentTabs.find(
    (tab) => tab.path === normalizeDocumentPath(path),
  );
    if (existing) {
      activateTab(existing.id);
      ui.rememberRecentFile(existing.path!);
      return true;
  }

  try {
    busy = true;
    const metadata = await openMarkdownPath(path);
    if (await loadOpenedDocument(metadata)) {
      await watchDocument(metadata.documentId, metadata.path);
    }
    ui.selectedTreePath = metadata.path;
    ui.rememberRecentFile(metadata.path);
    return true;
  } catch (error) {
    console.error("Failed to open workspace document", error);
    ui.statusText = "打开失败";
    return false;
  } finally {
    busy = false;
  }
}

async function openRecentFile(path?: string): Promise<void> {
  if (!path) return;
  const opened = await openWorkspaceMarkdown(path);
  if (!opened) {
    ui.forgetRecentFile(path);
    ui.statusText = "最近文件已不存在";
  }
}

async function collectWorkspaceMarkdown(path: string, found: string[], limit = 5_000): Promise<void> {
  if (found.length >= limit) return;
  const children = await listWorkspaceDirectory(path);
  for (const child of children) {
    if (found.length >= limit) break;
    if (child.isDirectory) await collectWorkspaceMarkdown(child.path, found, limit);
    else if (child.isMarkdown) found.push(child.path);
  }
}

async function quickOpen(): Promise<void> {
  if (!ui.workspaceRoot) {
    ui.statusText = "请先选择工作目录";
    ui.showSidebarView("files");
    return;
  }
  const query = await requestAppInput({ title: "快速打开", label: "输入文件名或路径", value: "", confirmText: "搜索" });
  if (query === null) return;
  try {
    const paths: string[] = [];
    await collectWorkspaceMarkdown(ui.workspaceRoot, paths);
    const needle = query.trim().toLocaleLowerCase();
    const matches = paths.filter((path) => path.toLocaleLowerCase().includes(needle)).slice(0, 20);
    if (!matches.length) { ui.statusText = "没有匹配的 Markdown 文件"; return; }
    const selected = matches.length === 1 ? matches[0] : await chooseUi(
      "快速打开",
      `找到 ${matches.length} 个匹配文件`,
      matches.map((path) => ({ value: path, label: path.slice(ui.workspaceRoot!.length).replace(/^[/\\]/, "") })),
    );
    if (selected) await openWorkspaceMarkdown(selected);
  } catch (error) {
    console.error("Quick open failed", error);
    ui.statusText = "快速打开失败";
  }
}

function updateDocumentSearch(query: string): void {
  searchQuery.value = query;
  const view = editorView.value;
  const needle = query.toLocaleLowerCase();
  if (!view || !needle) { searchResults.value = []; return; }
  const results: Array<{ from: number; to: number; line: number; preview: string }> = [];
  for (let number = 1; number <= view.state.doc.lines && results.length < 500; number += 1) {
    const line = view.state.doc.line(number);
    const haystack = line.text.toLocaleLowerCase();
    let offset = 0;
    while (results.length < 500) {
      const match = haystack.indexOf(needle, offset);
      if (match < 0) break;
      results.push({ from: line.from + match, to: line.from + match + query.length, line: number, preview: line.text.trim().slice(0, 160) });
      offset = match + Math.max(1, needle.length);
    }
  }
  searchResults.value = results;
}

function selectSearchResult(from: number, to: number): void {
  const view = editorView.value;
  if (!view) return;
  view.dispatch({ selection: EditorSelection.single(from, to), effects: EditorView.scrollIntoView(from, { y: "center" }) });
  view.focus();
}

function stepSearchResult(direction: -1 | 1): void {
  const view = editorView.value;
  const results = searchResults.value;
  if (!view || !results.length) return;
  const head = view.state.selection.main.head;
  let index = results.findIndex((result) => result.from >= head);
  if (index < 0) index = 0;
  if (direction < 0) index = (index - 1 + results.length) % results.length;
  else if (results[index]?.from === head) index = (index + 1) % results.length;
  selectSearchResult(results[index].from, results[index].to);
}

async function showSearch(): Promise<void> {
  ui.showSidebarView("search");
  await nextTick();
  document.querySelector<HTMLInputElement>("#zphyr-sidebar-search input")?.focus();
}

async function activeFileAction(action: "properties" | "reveal" | "revealTree" | "delete"): Promise<void> {
  const session = sessionManager?.activeSession();
  if (!session?.tab.path) { ui.statusText = "请先保存当前文档"; return; }
  const path = session.tab.path;
  const separator = path.includes("\\") ? "\\" : "/";
  const parent = path.slice(0, path.lastIndexOf(separator)) || separator;
  const root = ui.workspaceRoot;
  const withinRoot = root && (path === root || path.startsWith(`${root.replace(/[\\/]$/, "")}${separator}`));
  if (!withinRoot) {
    const registered = await setWorkspaceRoot(parent);
    ui.workspaceRoot = registered.path;
  }
  if (action === "properties") { await showWorkspaceEntryProperties(path); return; }
  if (action === "reveal") { await revealWorkspaceEntry(path); return; }
  if (action === "revealTree") {
    ui.selectedTreePath = path;
    ui.showSidebarView("files");
    return;
  }
  const warning = session.tab.dirty ? "未保存的修改也会丢失。" : "";
  if (!await confirmUi({ title: "删除文件", content: `确定将“${session.tab.title}”移入系统废纸篓吗？${warning}`, confirmText: "删除", danger: true })) return;
  await deleteWorkspaceEntry(path);
  await sessionManager?.close(session.tab.id, "discard");
  syncActiveSession();
  resetEmptyEditor();
  ui.statusText = "文件已移入废纸篓";
}

function nativeEditCommand(command: "cut" | "copy" | "paste"): void {
  editorView.value?.focus();
  document.execCommand(command);
}

async function copyCurrentImage(): Promise<void> {
  const view = editorView.value;
  if (!view) return;
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const match = line.text.match(/!\[[^\]]*\]\((?:<)?([^)>\s]+)(?:>)?(?:\s+["'][^"']*["'])?\)/);
  if (!match) { ui.statusText = "光标不在图片上"; return; }
  const platform = view.state.facet(atomicPlatformServicesFacet);
  const context = view.state.facet(atomicDocumentContextFacet);
  if (!platform.setImageClipboard) return;
  await platform.setImageClipboard(match[1], false, context);
  ui.statusText = "图片已复制";
}

async function insertCustomTable(argument?: string): Promise<void> {
  const view = editorView.value;
  if (!view) return;
  let value = argument ?? "3x3";
  if (value === "custom") {
    value = await requestAppInput({ title: "插入表格", label: "行数 × 列数", value: "3x3", confirmText: "插入" }) ?? "";
  }
  const match = value.match(/^(\d+)\s*[x×]\s*(\d+)$/i);
  if (!match) { ui.statusText = "请输入例如 3x4 的表格尺寸"; return; }
  insertTable(view, Number(match[1]), Number(match[2]));
}

async function createTabSibling(path: string, directory: boolean): Promise<void> {
  const node = workspaceNodeFromFilePath(path);
  const name = await requestAppInput({
    title: directory ? "新建文件夹" : "新建文件",
    label: directory ? "文件夹名称" : "文件名称",
    value: directory ? "新建文件夹" : "untitled.md",
    confirmText: "创建",
  });
  if (!name) return;
  const created = directory
    ? await createWorkspaceDirectory(node.parentPath, name)
    : await createWorkspaceFile(node.parentPath, name);
  ui.selectedTreePath = created.path;
}

async function runTabNodeAction(
  action: WorkspaceMenuAction,
  node: ReturnType<typeof workspaceNodeFromFilePath>,
): Promise<void> {
  try {
    if (action === "open") await openWorkspaceMarkdown(node.path);
    else if (action === "new-window") {
      await openWorkspaceWindow(ui.workspaceRoot ?? node.parentPath, node.path);
    } else if (action === "new-file") await createTabSibling(node.path, false);
    else if (action === "new-directory") await createTabSibling(node.path, true);
    else if (action === "duplicate") {
      const duplicate = await duplicateWorkspaceFile(node.path);
      ui.selectedTreePath = duplicate.path;
    } else if (action === "rename") {
      const newName = await requestAppInput({
        title: "重命名",
        label: "新名称",
        value: node.name,
      });
      if (!newName || newName === node.name) return;
      const renamed = await renameWorkspaceEntry(node.path, newName);
      await handleWorkspaceTreeEvent({
        kind: "rename",
        path: renamed.path,
        parentPath: renamed.parentPath,
        oldPath: node.path,
        oldParentPath: node.parentPath,
        isDirectory: false,
      });
      ui.selectedTreePath = renamed.path;
    } else if (action === "delete") {
      if (!await confirmUi({ title: "删除文件", content: `确定将“${node.name}”移入系统废纸篓吗？`, confirmText: "删除", danger: true })) return;
      await deleteWorkspaceEntry(node.path);
      await handleWorkspaceTreeEvent({
        kind: "remove",
        path: node.path,
        parentPath: node.parentPath,
        isDirectory: false,
      });
      ui.selectedTreePath = null;
    } else if (action === "properties") await showWorkspaceEntryProperties(node.path);
    else if (action === "copy-path") await copyWorkspacePath(node.path);
    else if (action === "reveal") await revealWorkspaceEntry(node.path);
    ui.statusText = "工作目录已更新";
  } catch (error) {
    console.error("Document tab workspace operation failed", error);
    ui.statusText = "文件操作失败";
  }
}

async function runTabContextAction(action: TabMenuAction, tab: DocumentTab): Promise<void> {
  if (action === "close") {
    await closeTab(tab.id);
    return;
  }
  if (action === "close-right" || action === "close-all") {
    const ids = tabIdsForCloseAction(ui.documentTabs, tab.id, action);
    await closeTabs(ids);
    return;
  }
  if (!tab.path) {
    ui.statusText = "请先保存文档，再使用文件菜单";
    return;
  }
  await activateTab(tab.id);
  const node = workspaceNodeFromFilePath(tab.path);
  await runTabNodeAction(action, node);
}

async function detachTab(tab: DocumentTab, screenX: number, screenY: number): Promise<void> {
  if (!isDesktopRuntime() || busy) return;
  const session = sessionManager?.session(tab.id);
  const persisted = sessionManager?.persistedTabs().find((entry) => entry.id === tab.id);
  if (!session || !persisted) return;
  const token = crypto.randomUUID();
  try {
    busy = true;
    await session.sync?.flush();
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const { once } = await import("@tauri-apps/api/event");
    const handoff: DocumentHandoff = {
      token,
      sourceWindow: getCurrentWindow().label,
      documentId: tab.documentId,
      title: tab.title,
      path: tab.path,
      encoding: tab.encoding,
      dirty: tab.dirty,
      selectionAnchor: persisted.selectionAnchor,
      selectionHead: persisted.selectionHead,
      documentAnchor: persisted.documentAnchor,
      editorMode: ui.editorMode,
      revision: 0,
      chars: 0,
      lines: 0,
    };
    await registerDocumentHandoff(handoff);
    const completed = new Promise<void>(async (resolve, reject) => {
      const unlisten = await once<{ token: string }>("document-handoff-complete", (event) => {
        if (event.payload.token !== token) return;
        unlisten();
        resolve();
      });
      window.setTimeout(() => { unlisten(); reject(new Error("新窗口载入超时")); }, 15_000);
    });
    const child = new WebviewWindow(`zphyr-${Date.now()}`, {
      url: `/?handoff=${encodeURIComponent(token)}`,
      title: tab.title,
      width: 1100,
      height: 760,
      minHeight: 480,
      x: Math.max(0, Math.round(screenX - 120)),
      y: Math.max(0, Math.round(screenY - 14)),
    });
    await new Promise<void>((resolve, reject) => {
      void child.once("tauri://created", () => resolve());
      void child.once<string>("tauri://error", (event) => reject(new Error(event.payload)));
    });
    await completed;
    await session.sync?.dispose();
    sessionManager?.detach(tab.id);
    syncActiveSession();
    if (ui.documentTabs.length === 0) await newFile();
  } catch (error) {
    await cancelDocumentHandoff(token).catch(() => undefined);
    console.error("Failed to detach document tab", error);
    ui.statusText = "标签移出失败";
  } finally {
    busy = false;
  }
}

async function restoreWindowHandoff(token: string): Promise<boolean> {
  const handoff = await claimDocumentHandoff(token);
  const sync = await createDocumentSync({
    documentId: handoff.documentId,
    initialText: "",
    initializeDocument: false,
    initialRevision: handoff.revision,
    onSyncStateChange: reportSyncState,
  });
  const tabId = crypto.randomUUID();
  sessionManager?.add({
    tab: {
      id: tabId, documentId: handoff.documentId, title: handoff.title, path: handoff.path,
      encoding: handoff.encoding, dirty: handoff.dirty, externalConflict: false, loading: "restoring",
    },
    document: "", editable: false, deferPreview: true, themeId: ui.themeId,
    editorMode: handoff.editorMode, sync,
  });
  await streamDocumentChunks({
    documentId: handoff.documentId,
    path: handoff.path ?? "",
    encoding: handoff.encoding,
    bytes: 0,
    chars: handoff.chars,
    lines: handoff.lines,
    revision: handoff.revision,
    diskHash: "",
  }, (chunk) => sessionManager?.appendChunk(tabId, chunk.text));
  sessionManager?.finishLoading(tabId, handoff.editorMode);
  sessionManager?.restorePosition(tabId, handoff.selectionAnchor, handoff.selectionHead, handoff.documentAnchor);
  syncActiveSession();
  const { emitTo } = await import("@tauri-apps/api/event");
  await emitTo(handoff.sourceWindow, "document-handoff-complete", { token });
  return true;
}

async function handleWorkspaceTreeEvent(event: WorkspaceTreeEvent): Promise<void> {
  if (event.kind === "rename" && event.oldPath) {
    for (const tab of ui.documentTabs) {
      if (!tab.path || (
        tab.path !== normalizeDocumentPath(event.oldPath) &&
        !tab.path.startsWith(`${normalizeDocumentPath(event.oldPath)}/`)
      )) continue;
      try {
        const relocatedPath = await relocateDocumentPath(
          tab.documentId,
          event.oldPath,
          event.path,
        );
        if (!relocatedPath) continue;
        await unwatchDocument(tab.documentId);
        sessionManager?.relocate(tab.id, relocatedPath);
        await watchDocument(tab.documentId, relocatedPath);
      } catch (error) {
        console.error("Failed to follow renamed workspace document", error);
        sessionManager?.markConflictByDocumentId(tab.documentId);
        ui.statusText = "文件重命名同步失败";
      }
    }
    syncActiveSession();
  } else if (event.kind === "remove") {
    sessionManager?.markDeleted(event.path);
    ui.statusText = "当前文件已被删除";
  }
}

async function reloadFile(): Promise<void> {
  if (busy || !currentPath || !isDesktopRuntime()) return;
  if (ui.isDirty && !await confirmUi({ title: "重新载入文件", content: "文件已在外部修改。重新载入会丢弃当前未保存内容，是否继续？", confirmText: "重新载入", danger: true })) {
    return;
  }

  try {
    busy = true;
    const reloadPath = currentPath;
    const activeTabId = sessionManager?.activeTabId();
    if (activeTabId) await sessionManager?.close(activeTabId, "discard");
    const metadata = await openMarkdownPath(reloadPath);
    if (await loadOpenedDocument(metadata)) {
      await watchDocument(metadata.documentId, metadata.path);
    }
  } catch (error) {
    console.error("Failed to reload document", error);
    ui.statusText = "重新载入失败";
  } finally {
    busy = false;
  }
}

async function loadOpenedDocument(metadata: OpenDocumentMetadata): Promise<boolean> {
  const existing = ui.documentTabs.find(
    (tab) => tab.path === normalizeDocumentPath(metadata.path),
  );
  if (existing) {
    await closeDocument(metadata.documentId);
    activateTab(existing.id);
    return false;
  }

  ui.statusText = "准备载入";
  const tabId = crypto.randomUUID();
  const sync = await createDocumentSync({
    documentId: metadata.documentId,
    initialText: "",
    initializeDocument: false,
    initialRevision: metadata.revision,
    onSyncStateChange: reportSyncState,
  });
  sessionManager?.add({
    tab: {
      id: tabId,
      documentId: metadata.documentId,
      title: fileNameFromPath(metadata.path),
      path: metadata.path,
      encoding: metadata.encoding,
      dirty: false,
      externalConflict: false,
      loading: "streaming",
    },
    document: "",
    editable: false,
    deferPreview: true,
    themeId: ui.themeId,
    editorMode: ui.editorMode,
    sync,
  });
  syncActiveSession();

  await streamDocumentChunks(metadata, (chunk) => {
    sessionManager?.appendChunk(tabId, chunk.text);
    const percent = metadata.chars === 0 ? 100 : Math.round((chunk.toChar / metadata.chars) * 100);
    ui.statusText = `正在载入 ${percent}%`;
  });

  sessionManager?.finishLoading(tabId, ui.editorMode);
  if (sessionManager?.activeTabId() === tabId) editorView.value?.focus();
  ui.statusText = `已载入 · ${formatBytes(metadata.bytes)}`;
  return true;
}

async function saveFile(): Promise<void> {
  const session = sessionManager?.activeSession();
  if (!session || busy) return;
  await saveSession(session, false);
}

async function saveFileAs(): Promise<void> {
  const session = sessionManager?.activeSession();
  if (!session || busy) return;
  await saveSession(session, true);
}

async function saveSession(session: DocumentSession, saveAs: boolean): Promise<boolean> {
  if (busy) return false;
  if (!isDesktopRuntime()) {
    ui.statusText = "文件操作仅在桌面端可用";
    return false;
  }

  try {
    if (
      session.tab.externalConflict &&
      !await confirmUi({ title: "覆盖外部修改", content: "文件已被其他程序修改。继续保存将覆盖外部更改，是否继续？", confirmText: "覆盖保存", danger: true })
    ) {
      return false;
    }
    busy = true;
    ui.statusText = "正在保存";
    await session.sync?.flush();
    const path = await chooseMarkdownSavePath(saveAs ? undefined : session.tab.path ?? undefined);
    if (!path) {
      ui.statusText = "已取消保存";
      return false;
    }
    const oldPath = session.tab.path;
    await saveDocument(session.tab.documentId, path);
    if (oldPath !== path) {
      if (oldPath) await unwatchDocument(session.tab.documentId);
      await watchDocument(session.tab.documentId, path);
    }
    sessionManager?.markSaved(session.tab.id, path, "UTF-8");
    ui.rememberRecentFile(path);
    syncActiveSession();
    ui.statusText = "已保存";
    return true;
  } catch (error) {
    console.error("Failed to save document", error);
    ui.statusText = "保存失败";
    return false;
  } finally {
    busy = false;
  }
}

async function closeTab(tabId: string): Promise<void> {
  const session = sessionManager?.session(tabId);
  if (!session) return;
  let decision: "save" | "discard" | "cancel" | undefined;
  if (session.tab.dirty) {
    decision = await chooseUi("关闭文档", `保存对“${session.tab.title}”的更改吗？`, [
      { value: "save", label: "保存", type: "primary" },
      { value: "discard", label: "不保存", type: "error" },
      { value: "cancel", label: "取消" },
    ]) ?? "cancel";
  }
  const result = await sessionManager?.close(tabId, decision);
  syncActiveSession();
  if (result === "closed" && ui.documentTabs.length === 0) resetEmptyEditor();
}

function resetEmptyEditor(): void {
  if (!editorView.value || ui.documentTabs.length !== 0) return;
  currentDocumentId = "empty";
  currentPath = undefined;
  outlineItems.value = [];
  activeOutlineId.value = null;
  ui.activeCharacterCount = 0;
  editorView.value.setState(createEditorState({
    document: "",
    documentId: "empty",
    editable: false,
    themeId: ui.themeId,
    editorMode: ui.editorMode,
    onOutlineChange: updateOutline,
  }));
  editorView.value.requestMeasure();
}

async function closeTabs(tabIds: readonly string[]): Promise<BatchCloseResult> {
  const sessions = tabIds.flatMap((tabId) => {
    const session = sessionManager?.session(tabId);
    return session ? [session] : [];
  });
  if (!sessions.length) return "closed";

  const dirtySessions = sessions.filter((session) => session.tab.dirty);
  let decision: BatchCloseDecision = "discard-all";
  if (dirtySessions.length) {
    decision = await chooseUi(
      "关闭多个文档",
      `共有 ${dirtySessions.length} 个文档尚未保存。`,
      [
        { value: "save-all", label: "全部保存", type: "primary" },
        { value: "discard-all", label: "全部不保存", type: "error" },
        { value: "cancel", label: "取消" },
      ],
    ) ?? "cancel";
  }
  const sessionsById = new Map(sessions.map((session) => [session.tab.id, session]));
  const result = await executeBatchClose(
    sessions.map((session) => session.tab.id),
    new Set(dirtySessions.map((session) => session.tab.id)),
    decision,
    {
      save: async (tabId) => {
        const session = sessionsById.get(tabId);
        return session ? saveSession(session, false) : false;
      },
      close: async (tabId) => {
        await sessionManager?.close(tabId, "discard");
      },
    },
  );
  if (result !== "closed") return result;
  syncActiveSession();
  resetEmptyEditor();
  return result;
}

function handleExternalChange(change: ExternalDocumentChange): void {
  if (sessionManager?.markConflictByDocumentId(change.documentId)) {
    ui.statusText = "文件已在外部修改";
  }
}

function handleGlobalShortcut(event: KeyboardEvent): void {
  if (event.defaultPrevented) return;
  const command = commandFromKeyboardEvent(event);
  if (!command) return;
  event.preventDefault();
  void appCommands.execute(command.id, command.argument);
}

function registerCommands(): void {
  const withView = (run: (view: EditorView, argument?: string) => unknown) => (argument?: string) => {
    const view = editorView.value;
    if (view) run(view, argument);
  };
  commandDisposers.push(
    appCommands.register("file.new", newFile),
    appCommands.register("file.open", openFile),
    appCommands.register("file.openRecent", openRecentFile),
    appCommands.register("file.quickOpen", quickOpen),
    appCommands.register("file.save", saveFile),
    appCommands.register("file.saveAs", saveFileAs),
    appCommands.register("file.closeTab", async () => {
      if (ui.activeTabId) await closeTab(ui.activeTabId);
    }),
    appCommands.register("file.properties", () => activeFileAction("properties")),
    appCommands.register("file.revealTree", () => activeFileAction("revealTree")),
    appCommands.register("file.reveal", () => activeFileAction("reveal")),
    appCommands.register("file.delete", () => activeFileAction("delete")),
    appCommands.register("edit.undo", () => {
      if (editorView.value) undo(editorView.value);
    }),
    appCommands.register("edit.redo", () => {
      if (editorView.value) redo(editorView.value);
    }),
    appCommands.register("edit.cut", () => nativeEditCommand("cut")),
    appCommands.register("edit.copy", () => nativeEditCommand("copy")),
    appCommands.register("edit.paste", () => nativeEditCommand("paste")),
    appCommands.register("edit.selectAll", withView((view) => selectAll(view))),
    appCommands.register("edit.copyImage", copyCurrentImage),
    appCommands.register("edit.copyPlain", withView((view) => copySelectionAs(view, "plain"))),
    appCommands.register("edit.copyMarkdown", withView((view) => copySelectionAs(view, "markdown"))),
    appCommands.register("edit.copyHtml", withView((view) => copySelectionAs(view, "html-source"))),
    appCommands.register("edit.copySimplified", withView((view) => copySelectionAs(view, "simplified"))),
    appCommands.register("edit.pastePlain", async () => { if (editorView.value) await pastePlainText(editorView.value); }),
    appCommands.register("edit.insertImage", async () => {
      if (editorView.value) await chooseAndInsertImages(editorView.value);
    }),
    appCommands.register("paragraph.heading", withView((view, argument) => setHeading(view, Number(argument ?? 0)))),
    appCommands.register("paragraph.promote", withView((view) => changeHeadingLevel(view, -1))),
    appCommands.register("paragraph.demote", withView((view) => changeHeadingLevel(view, 1))),
    appCommands.register("paragraph.table", insertCustomTable),
    appCommands.register("paragraph.mathBlock", withView((view) => insertBlock(view, "math"))),
    appCommands.register("paragraph.codeBlock", withView((view) => insertBlock(view, "code"))),
    appCommands.register("paragraph.quote", withView((view) => toggleLinePrefix(view, "quote"))),
    appCommands.register("paragraph.orderedList", withView((view) => toggleLinePrefix(view, "ordered"))),
    appCommands.register("paragraph.unorderedList", withView((view) => toggleLinePrefix(view, "unordered"))),
    appCommands.register("paragraph.taskList", withView((view) => toggleLinePrefix(view, "task"))),
    appCommands.register("format.bold", withView((view) => toggleInline(view, "**"))),
    appCommands.register("format.italic", withView((view) => toggleInline(view, "*"))),
    appCommands.register("format.underline", withView((view) => toggleInline(view, "<u>", "</u>"))),
    appCommands.register("format.code", withView((view) => toggleInline(view, "`"))),
    appCommands.register("format.inlineMath", withView((view) => toggleInline(view, "$"))),
    appCommands.register("format.strike", withView((view) => toggleInline(view, "~~"))),
    appCommands.register("format.comment", withView((view) => toggleInline(view, "<!-- ", " -->"))),
    appCommands.register("format.link", withView((view) => toggleInline(view, "[", "](https://)"))),
    appCommands.register("view.toggleSidebar", ui.toggleSidebar),
    appCommands.register("view.toggleTheme", ui.toggleTheme),
    appCommands.register("view.toggleSourceMode", ui.toggleEditorMode),
    appCommands.register("view.files", () => ui.showSidebarView("files")),
    appCommands.register("view.outline", () => ui.showSidebarView("outline")),
    appCommands.register("view.search", showSearch),
    appCommands.register("theme.select", (argument) => {
      if (!isThemeId(argument)) return;
      const definition = themeDefinition(argument);
      ui.colorMode = definition.scheme;
      if (definition.scheme === "light") ui.lightThemeId = argument;
      else ui.darkThemeId = argument;
    }),
    appCommands.register("app.openSettings", ui.openSettings),
  );
}

async function listenForNativeCommands(): Promise<Unlisten> {
  if (!isDesktopRuntime()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen<AppCommandPayload>("app-command", (event) => {
    const { id, argument } = event.payload;
    if (APP_COMMANDS.some((command) => command.id === id)) void appCommands.execute(id, argument);
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

function installScrollTestHarness(): void {
  if (!import.meta.env.DEV || !sessionManager || !editorView.value) return;
  const manager = sessionManager;
  const view = editorView.value;
  window.__ZPHYR_TRANSACTION_AUDIT__ = { transactions: 0 };
  window.__ZPHYR_SCROLL_TEST__ = {
    async loadGenerated(bytes) {
      const documentId = crypto.randomUUID();
      const tabId = crypto.randomUUID();
      const sync = await createDocumentSync({
        documentId,
        initialText: "",
        onSyncStateChange: reportSyncState,
      });
      manager.add({
        tab: {
          id: tabId,
          documentId,
          title: `scroll-${Math.round(bytes / 1024 / 1024)}MiB.md`,
          path: null,
          encoding: "UTF-8",
          dirty: false,
          externalConflict: false,
          loading: "streaming",
        },
        document: "",
        editable: false,
        deferPreview: true,
        themeId: ui.themeId,
        editorMode: "wysiwyg",
        sync,
      });
      const block = [
        "# Stable H1",
        "",
        "## Stable mixed block",
        "",
        "### Stable H3",
        "",
        "#### Stable H4",
        "",
        "English text and **bold Markdown** with a [link](https://example.com).",
        "",
        "```ts",
        "const stableLineBox = true",
        "console.log(stableLineBox)",
        "```",
        "",
        "| column | value |",
        "| --- | ---: |",
        "| stable | 42 |",
        "",
        "$$",
        "E = mc^2",
        "$$",
        "",
        "```mermaid",
        "graph LR; A[Pending] --> B[Final]",
        "```",
        "",
        "<div>stable HTML preview</div>",
        "",
        "![delayed image](https://example.invalid/zphyr-delayed.png)",
        "",
        `${"incremental markdown text ".repeat(1000)}`,
        "",
      ].join("\n");
      const chunkTarget = 256 * 1024;
      let loaded = 0;
      while (loaded < bytes) {
        let chunk = "";
        while (chunk.length < chunkTarget && loaded + chunk.length < bytes) chunk += block;
        chunk = chunk.slice(0, Math.min(chunk.length, bytes - loaded));
        manager.appendChunk(tabId, chunk);
        loaded += chunk.length;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      manager.finishLoading(tabId, "wysiwyg");
      manager.restorePosition(tabId, 0, 0, 0);
      window.__ZPHYR_TRANSACTION_AUDIT__!.transactions = 0;
      return view.state.doc.length;
    },
    resetTransactions() {
      window.__ZPHYR_TRANSACTION_AUDIT__!.transactions = 0;
    },
    snapshot() {
      const from = view.visibleRanges[0]?.from ?? view.viewport.from;
      return {
        from,
        top: view.coordsAtPos(from)?.top ?? null,
        transactions: window.__ZPHYR_TRANSACTION_AUDIT__!.transactions,
      };
    },
    anchorTop(position) {
      return view.coordsAtPos(Math.min(position, view.state.doc.length))?.top ?? null;
    },
    async typeSamples(count) {
      const samples: number[] = [];
      for (let index = 0; index < count; index += 1) {
        const position = Math.min(view.state.doc.length, view.viewport.from + index);
        const started = performance.now();
        view.dispatch({ changes: { from: position, insert: "x" }, userEvent: "input.type" });
        samples.push(performance.now() - started);
        await Promise.resolve();
      }
      samples.sort((a, b) => a - b);
      return {
        p95Ms: samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))] ?? 0,
        samples,
      };
    },
    async toggleTheme() {
      await appCommands.execute("view.toggleTheme");
    },
  };
}

onMounted(async () => {
  if (!host.value) return;
  editorView.value = createEditor({
    parent: host.value,
    document: "",
    themeId: ui.themeId,
    editorMode: "source",
    onOutlineChange: updateOutline,
  });
  sessionManager = new DocumentSessionManager(editorView.value, {
    onOutlineChange: updateOutline,
    onTabsChange(tabs, activeTabId) {
      ui.setDocumentTabs(tabs, activeTabId);
      syncActiveSession();
      scheduleSessionPersistence();
      scheduleNativeMenuSync();
    },
    onDocumentContentChange(session) {
      ui.activeCharacterCount = session.state.doc.length;
      if (session.tab.id === ui.activeTabId && searchQuery.value) updateDocumentSearch(searchQuery.value);
      scheduleSessionPersistence();
    },
    onEditorUpdate(update) {
      if (update.selectionSet || update.docChanged) scheduleNativeMenuSync();
    },
    onSave: (session) => saveSession(session, false),
    onCloseDocument: async (documentId) => {
      if (isDesktopRuntime()) await closeDocument(documentId);
    },
  });
  registerCommands();
  scheduleNativeMenuSync();
  // Capture application shortcuts before CodeMirror's default keymap. In
  // particular CodeMirror binds Mod-/ to line comments, while Zphyr reserves
  // it for switching between source and live-preview modes.
  window.addEventListener("keydown", handleGlobalShortcut, true);
  window.addEventListener("blur", handleWindowBlur);
  window.addEventListener("zphyr-asset-error", handleAssetError);
  disposeFontReady = onEditorFontsReady(requestEditorLayoutMeasure);
  unlistenExternalChanges = await listenForExternalDocumentChanges(handleExternalChange);
  unlistenExternalOpen = await listenForExternalOpenRequests((paths) => void takeExternalOpenPaths()
    .then((pending) => openMarkdownPaths(pending.length ? pending : paths)));
  unlistenNativeCommands = await listenForNativeCommands();
  unlistenImageDrops = await listenForNativeDrops(editorView.value, openMarkdownPaths).catch((error) => {
    console.error("Failed to install native image drop listener", error);
    return undefined;
  });
  const handoffToken = new URLSearchParams(window.location.search).get("handoff");
  const restored = handoffToken ? await restoreWindowHandoff(handoffToken).catch((error) => {
    console.error("Failed to restore window handoff", error);
    return false;
  }) : await restoreConfiguredSession().catch((error) => {
    console.error("Failed to restore app session", error);
    return false;
  });
  if (!restored) await initializeWelcome();
  installScrollTestHarness();
  const requestedFile = new URLSearchParams(window.location.search).get("openFile");
  if (requestedFile) await openWorkspaceMarkdown(requestedFile);
  const externalPaths = await takeExternalOpenPaths();
  if (externalPaths.length) await openMarkdownPaths(externalPaths);
});

onBeforeUnmount(() => {
  isShuttingDown = true;
  if (sessionPersistenceTimer) {
    window.clearTimeout(sessionPersistenceTimer);
    sessionPersistenceTimer = 0;
  }
  if (nativeMenuTimer) window.clearTimeout(nativeMenuTimer);
  window.removeEventListener("keydown", handleGlobalShortcut, true);
  window.removeEventListener("blur", handleWindowBlur);
  window.removeEventListener("zphyr-asset-error", handleAssetError);
  disposeFontReady?.();
  disposeFontReady = undefined;
  unlistenExternalChanges?.();
  unlistenExternalChanges = undefined;
  unlistenExternalOpen?.();
  unlistenExternalOpen = undefined;
  unlistenNativeCommands?.();
  unlistenNativeCommands = undefined;
  unlistenImageDrops?.();
  unlistenImageDrops = undefined;
  for (const dispose of commandDisposers.splice(0)) dispose();
  if (sessionManager && isDesktopRuntime()) {
    const manager = sessionManager;
    void queueSessionPersistence()
      .catch((error) => console.error("Failed to persist app session", error))
      .finally(() => void manager.dispose(false));
  } else {
    void sessionManager?.dispose(false);
  }
  sessionManager = undefined;
  editorView.value?.destroy();
  editorView.value = undefined;
  delete window.__ZPHYR_SCROLL_TEST__;
  delete window.__ZPHYR_TRANSACTION_AUDIT__;
  if (resizeFrame) window.cancelAnimationFrame(resizeFrame);
  if (editorScrollRecoveryTimer) window.clearTimeout(editorScrollRecoveryTimer);
  editorScrollRecoveryTimer = 0;
  for (const timer of scrollActivityTimers.values()) window.clearTimeout(timer);
  scrollActivityTimers.clear();
});

defineExpose({
  openFile,
  reloadFile,
  saveFile,
  saveFileAs,
  newFile,
  activateTab,
  closeTab,
  runTabContextAction,
  detachTab,
});
</script>

<template>
  <section
    ref="pane"
    class="editor-pane"
    :class="{ 'is-sidebar-visible': ui.sidebarVisible }"
    :style="{ '--sidebar-width': `${ui.sidebarWidth}px` }"
    @scroll.capture="handleScrollActivity"
    @pointerdown.capture="handleNarrowContentPointerDown"
    @wheel="handleDocumentWheel"
  >
    <SidebarPanel
      :outline-items="outlineItems"
      :active-outline-id="activeOutlineId"
      :search-query="searchQuery"
      :search-results="searchResults"
      @open-markdown="openWorkspaceMarkdown"
      @select-outline="selectOutlineItem"
      @update-search="updateDocumentSearch"
      @select-search="selectSearchResult"
      @step-search="stepSearchResult"
      @workspace-event="handleWorkspaceTreeEvent"
    />
    <div
      class="sidebar-resize-handle"
      role="separator"
      aria-label="调整侧栏宽度"
      aria-orientation="vertical"
      :aria-valuemin="180"
      :aria-valuemax="480"
      :aria-valuenow="ui.sidebarWidth"
      tabindex="0"
      @pointerdown="handleSidebarResizeStart"
      @pointermove="handleSidebarResizeMove"
      @pointerup="finishSidebarResize"
      @pointercancel="finishSidebarResize"
      @keydown="handleSidebarResizeKeydown"
    ></div>
    <NButton
      v-if="ui.sidebarVisible"
      quaternary
      class="sidebar-backdrop"
      aria-label="关闭侧栏"
      @click="ui.closeSidebar"
    />
    <div class="editor-surface">
      <div ref="host" class="editor-host" aria-label="Markdown 编辑器" />
      <footer class="statusbar" aria-label="文档状态" aria-live="polite">
        <span>{{ ui.editorMode === "wysiwyg" ? "所见即所得" : "源码" }}</span>
        <span>{{ ui.activeCharacterCount.toLocaleString() }} 字符</span>
      </footer>
    </div>
  </section>
</template>

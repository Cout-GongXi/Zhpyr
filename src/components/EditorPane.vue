<script setup lang="ts">
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  useTemplateRef,
  watch,
} from "vue";
import type { EditorView } from "@codemirror/view";
import { redo, undo } from "@codemirror/commands";
import SidebarPanel from "./SidebarPanel.vue";
import {
  createEditor,
} from "../editor/create-editor";
import { scrollToOutlineItem, type OutlineItem } from "../editor/typora-mode/outline";
import { runOrDeferWidgetUpdate } from "../editor/typora-mode/composition-guard";
import {
  chooseAndOpenMarkdownFile,
  chooseMarkdownSavePath,
  closeDocument,
  fileNameFromPath,
  isDesktopRuntime,
  listenForExternalDocumentChanges,
  openMarkdownPath,
  saveDocument,
  streamDocumentChunks,
  relocateDocumentPath,
  unwatchDocument,
  watchDocument,
  type ExternalDocumentChange,
  type OpenDocumentMetadata,
  type Unlisten,
} from "../editor/files/tauri-files";
import { createDocumentSync } from "../editor/sync/tauri-sync";
import type { DocumentSync, SyncState } from "../editor/sync/types";
import { useUiStore } from "../stores/ui";
import {
  copyWorkspacePath,
  createWorkspaceDirectory,
  createWorkspaceFile,
  deleteWorkspaceEntry,
  duplicateWorkspaceFile,
  openWorkspaceWindow,
  renameWorkspaceEntry,
  revealWorkspaceEntry,
  showWorkspaceEntryProperties,
  type WorkspaceTreeEvent,
} from "../workspace/tauri-workspace";
import {
  showWorkspaceNodeMenu,
  workspaceNodeFromFilePath,
  type WorkspaceMenuAction,
} from "../workspace/context-menu";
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
} from "../commands/registry";
import { requestAppInput } from "../ui/input-dialog";

const host = useTemplateRef<HTMLDivElement>("host");
const pane = useTemplateRef<HTMLElement>("pane");
const editorView = shallowRef<EditorView>();
let documentSync: DocumentSync | undefined;
let currentDocumentId = "welcome";
let currentPath: string | undefined;
let sessionManager: DocumentSessionManager | undefined;
let busy = false;
let unlistenExternalChanges: Unlisten | undefined;
let unlistenNativeCommands: Unlisten | undefined;
const commandDisposers: Array<() => void> = [];
const ui = useUiStore();
const scrollActivityTimers = new Map<HTMLElement, number>();
let resizePointerId: number | undefined;
let resizeStartX = 0;
let resizeStartWidth = 0;
let pendingSidebarWidth: number | undefined;
let resizeFrame = 0;
let sessionPersistenceTimer = 0;
let sessionPersistenceQueue: Promise<unknown> = Promise.resolve();
let isShuttingDown = false;

const starterDocument = `# 欢迎使用 zphyr

这是一个以 **Markdown 为唯一内容源** 的桌面编辑器内核。

将光标移出 *强调文本* 或 [项目主页](https://example.com) 后，语法标记会自动隐藏；光标进入对应范围时，源码会恢复显示。

## 编辑器验证项

- 标题、粗体和斜体的动态标记
- 链接的富文本 / 源码双态
- 行内代码与可视化编辑的围栏代码块
- 行内公式 $E = mc^2$ 与块公式
- Markdown 表格、Mermaid、HTML 预览、脚注和大纲
- 中文输入法组合输入保护
- CodeMirror 增量解析与视口 Decoration
- 32ms 合并的前后端文本增量

\`\`\`ts
const message = "CodeMirror 只保存 Markdown 源码"
console.log(message)
\`\`\`

$$
\\int_0^1 x^2 \\, dx = \\frac{1}{3}
$$

| 功能 | 状态 |
| :--- | ---: |
| 表格 | 可视化 |
| 大纲 | 增量 |

\`\`\`mermaid
graph TD
  A[Markdown] --> B[CodeMirror]
  B --> C[Typora Mode]
\`\`\`

<div class="note-preview">HTML 块会在离开源码后安全预览。</div>

脚注引用示例[^note]

[^note]: 这是一个脚注定义。

请直接在这里输入中文、Emoji 🎉，并测试撤销、复制和粘贴。
`;

watch(
  () => ui.themeId,
  (themeId) => {
    sessionManager?.setTheme(themeId);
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
    ui.themeId,
    ui.fontFamily,
    ui.editorMode,
    ui.sidebarVisible,
    ui.restoreLastSession,
    ui.defaultOpenDirectory,
  ],
  () => scheduleSessionPersistence(),
);

function scheduleSessionPersistence(delay = 1_200): void {
  if (!isDesktopRuntime() || !ui.restoreLastSession || isShuttingDown) return;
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
  if (!manager || !isDesktopRuntime() || !ui.restoreLastSession) {
    return sessionPersistenceQueue;
  }
  const captured = captureDocumentSessions(manager);
  const workspace = ui.workspaceRoot;
  const settings = {
    theme: ui.themeId,
    fontFamily: ui.fontFamily,
    defaultEditorMode: ui.editorMode,
    sidebarVisible: ui.sidebarVisible,
    restoreLastSession: ui.restoreLastSession,
    defaultOpenDirectory: ui.defaultOpenDirectory,
  };
  sessionPersistenceQueue = sessionPersistenceQueue
    .catch(() => undefined)
    .then(() => persistDocumentSessions(manager, workspace, settings, captured));
  return sessionPersistenceQueue;
}

function goToOutlineItem(item: OutlineItem): void {
  if (!editorView.value) return;
  scrollToOutlineItem(editorView.value, item);
}

function handleScrollActivity(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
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
  if (!editorView.value) return;
  const view = editorView.value;
  runOrDeferWidgetUpdate(view, () => view.requestMeasure());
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
    initialText: starterDocument,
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
    document: starterDocument,
    themeId: ui.themeId,
    editorMode: ui.editorMode,
    sync,
  });
  syncActiveSession();
  editorView.value?.focus();
}

async function restoreLastSession(): Promise<boolean> {
  if (!isDesktopRuntime() || !ui.restoreLastSession) return false;
  const persisted = await readPersistedDocumentSessions();
  if (!persisted || persisted.tabs.length === 0) return false;

  ui.themeId = persisted.ui.theme;
  ui.fontFamily = persisted.ui.fontFamily;
  ui.editorMode = persisted.ui.defaultEditorMode;
  ui.sidebarVisible = persisted.ui.sidebarVisible;
  ui.restoreLastSession = persisted.ui.restoreLastSession;
  ui.defaultOpenDirectory = persisted.ui.defaultOpenDirectory ?? null;
  ui.workspaceRoot = persisted.workspace;

  const tabsById = new Map(persisted.tabs.map((tab) => [tab.id, tab]));
  const draftsByTab = new Map(persisted.drafts.map((draft) => [draft.tabId, draft]));
  for (const tabId of persisted.tabOrder) {
    const tab = tabsById.get(tabId);
    if (!tab) continue;
    await restorePersistedTab(tab, draftsByTab.get(tabId));
  }
  if (persisted.activeTabId) activateTab(persisted.activeTabId);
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
    deferTyporaGeometry: true,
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
  documentSync = session?.sync ?? undefined;
  ui.activeCharacterCount = session?.state.doc.length ?? 0;
}

function activateTab(tabId: string): void {
  if (!sessionManager?.switchTo(tabId)) return;
  syncActiveSession();
  editorView.value?.focus();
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
  let metadata: OpenDocumentMetadata | undefined;
  try {
    metadata = await chooseAndOpenMarkdownFile(ui.defaultOpenDirectory ?? undefined);
    if (!metadata) return;
    busy = true;
    if (await loadOpenedDocument(metadata)) {
      await watchDocument(metadata.documentId, metadata.path);
    }
  } catch (error) {
    console.error("Failed to open document", error);
    ui.statusText = "打开失败";
  } finally {
    busy = false;
  }
}

async function openWorkspaceMarkdown(path: string): Promise<void> {
  if (busy) return;
  const existing = ui.documentTabs.find(
    (tab) => tab.path === normalizeDocumentPath(path),
  );
  if (existing) {
    activateTab(existing.id);
    return;
  }

  try {
    busy = true;
    const metadata = await openMarkdownPath(path);
    if (await loadOpenedDocument(metadata)) {
      await watchDocument(metadata.documentId, metadata.path);
    }
    ui.selectedTreePath = metadata.path;
  } catch (error) {
    console.error("Failed to open workspace document", error);
    ui.statusText = "打开失败";
  } finally {
    busy = false;
  }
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
      if (!window.confirm(`确定将“${node.name}”移入系统废纸篓吗？`)) return;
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

async function showTabContextMenu(event: MouseEvent, tab: DocumentTab): Promise<void> {
  event.preventDefault();
  if (!tab.path) {
    ui.statusText = "请先保存文档，再使用文件菜单";
    return;
  }
  activateTab(tab.id);
  const node = workspaceNodeFromFilePath(tab.path);
  await showWorkspaceNodeMenu(node, runTabNodeAction);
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
  if (ui.isDirty && !window.confirm("文件已在外部修改。重新载入会丢弃当前未保存内容，是否继续？")) {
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
    deferTyporaGeometry: true,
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
      !window.confirm("文件已被其他程序修改。继续保存将覆盖外部更改，是否继续？")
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
    if (window.confirm(`保存对“${session.tab.title}”的更改吗？`)) {
      decision = "save";
    } else if (window.confirm("不保存并关闭该标签？")) {
      decision = "discard";
    } else {
      decision = "cancel";
    }
  }
  const result = await sessionManager?.close(tabId, decision);
  syncActiveSession();
  if (result === "closed" && ui.documentTabs.length === 0) await newFile();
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
  void appCommands.execute(command);
}

function registerCommands(): void {
  commandDisposers.push(
    appCommands.register("file.new", newFile),
    appCommands.register("file.open", openFile),
    appCommands.register("file.save", saveFile),
    appCommands.register("file.saveAs", saveFileAs),
    appCommands.register("file.closeTab", async () => {
      if (ui.activeTabId) await closeTab(ui.activeTabId);
    }),
    appCommands.register("edit.undo", () => {
      if (editorView.value) undo(editorView.value);
    }),
    appCommands.register("edit.redo", () => {
      if (editorView.value) redo(editorView.value);
    }),
    appCommands.register("view.toggleSidebar", ui.toggleSidebar),
    appCommands.register("view.toggleTheme", ui.toggleTheme),
    appCommands.register("view.toggleSourceMode", ui.toggleEditorMode),
    appCommands.register("app.openSettings", ui.openSettings),
  );
}

async function listenForNativeCommands(): Promise<Unlisten> {
  if (!isDesktopRuntime()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen<{ id: string }>("app-command", (event) => {
    const id = event.payload.id as AppCommandId;
    if (APP_COMMANDS.some((command) => command.id === id)) void appCommands.execute(id);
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
        deferTyporaGeometry: true,
        themeId: ui.themeId,
        editorMode: "typora",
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
      manager.finishLoading(tabId, "typora");
      manager.restorePosition(tabId, 0, 0, 0);
      window.__ZZYPHYR_PERFORMANCE__?.clear();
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
      for (let index = 0; index < count; index += 1) {
        const position = Math.min(view.state.doc.length, view.viewport.from + index);
        view.dispatch({ changes: { from: position, insert: "x" }, userEvent: "input.type" });
        await Promise.resolve();
      }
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
  });
  sessionManager = new DocumentSessionManager(editorView.value, {
    onTabsChange(tabs, activeTabId) {
      ui.setDocumentTabs(tabs, activeTabId);
      syncActiveSession();
      scheduleSessionPersistence();
    },
    onOutlineChange(snapshot) {
      ui.outlineItems = snapshot.items;
      ui.activeOutlineId = snapshot.activeId;
    },
    onSave: (session) => saveSession(session, false),
    onCloseDocument: async (documentId) => {
      if (isDesktopRuntime()) await closeDocument(documentId);
    },
  });
  registerCommands();
  window.addEventListener("keydown", handleGlobalShortcut);
  window.addEventListener("zphyr-asset-error", handleAssetError);
  unlistenExternalChanges = await listenForExternalDocumentChanges(handleExternalChange);
  unlistenNativeCommands = await listenForNativeCommands();
  const restored = await restoreLastSession().catch((error) => {
    console.error("Failed to restore app session", error);
    return false;
  });
  if (!restored) await initializeWelcome();
  installScrollTestHarness();
  const requestedFile = new URLSearchParams(window.location.search).get("openFile");
  if (requestedFile) await openWorkspaceMarkdown(requestedFile);
});

onBeforeUnmount(() => {
  isShuttingDown = true;
  if (sessionPersistenceTimer) {
    window.clearTimeout(sessionPersistenceTimer);
    sessionPersistenceTimer = 0;
  }
  window.removeEventListener("keydown", handleGlobalShortcut);
  window.removeEventListener("zphyr-asset-error", handleAssetError);
  unlistenExternalChanges?.();
  unlistenExternalChanges = undefined;
  unlistenNativeCommands?.();
  unlistenNativeCommands = undefined;
  for (const dispose of commandDisposers.splice(0)) dispose();
  if (sessionManager && isDesktopRuntime() && ui.restoreLastSession) {
    const manager = sessionManager;
    void queueSessionPersistence()
      .catch((error) => console.error("Failed to persist app session", error))
      .finally(() => void manager.dispose(false));
  } else {
    void sessionManager?.dispose(false);
  }
  documentSync = undefined;
  sessionManager = undefined;
  editorView.value?.destroy();
  editorView.value = undefined;
  delete window.__ZPHYR_SCROLL_TEST__;
  delete window.__ZPHYR_TRANSACTION_AUDIT__;
  if (resizeFrame) window.cancelAnimationFrame(resizeFrame);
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
  showTabContextMenu,
});
</script>

<template>
  <section
    ref="pane"
    class="editor-pane"
    :class="{ 'is-sidebar-visible': ui.sidebarVisible }"
    :style="{ '--sidebar-width': `${ui.sidebarWidth}px` }"
    @scroll.capture="handleScrollActivity"
  >
    <SidebarPanel
      @open-markdown="openWorkspaceMarkdown"
      @select-outline="goToOutlineItem"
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
    <button
      v-if="ui.sidebarVisible"
      type="button"
      class="sidebar-backdrop"
      aria-label="关闭侧栏"
      @click="ui.closeSidebar"
    ></button>
    <div class="editor-surface">
      <div ref="host" class="editor-host" aria-label="Markdown 编辑器" />
      <footer class="statusbar" aria-label="文档状态" aria-live="polite">
        <span>{{ ui.editorMode === "typora" ? "所见即所得" : "源码" }}</span>
        <span>{{ ui.activeCharacterCount.toLocaleString() }} 字符</span>
      </footer>
    </div>
  </section>
</template>

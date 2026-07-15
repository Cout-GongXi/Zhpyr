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
import SidebarPanel from "./SidebarPanel.vue";
import {
  appendDocumentChunk,
  createEditor,
  enableDeferredEditorGeometry,
  setEditorDocumentContext,
  setEditorEditable,
  setEditorMode,
  setEditorTheme,
} from "../editor/create-editor";
import { scrollToOutlineItem, type OutlineItem } from "../editor/typora-mode/outline";
import { runOrDeferWidgetUpdate } from "../editor/typora-mode/composition-guard";
import {
  chooseAndOpenMarkdownFile,
  chooseMarkdownSavePath,
  fileNameFromPath,
  isDesktopRuntime,
  listenForExternalDocumentChanges,
  openMarkdownPath,
  saveDocument,
  streamDocumentChunks,
  unwatchDocument,
  relocateDocumentPath,
  watchDocument,
  type ExternalDocumentChange,
  type OpenDocumentMetadata,
  type Unlisten,
} from "../editor/files/tauri-files";
import { createDocumentSync } from "../editor/sync/tauri-sync";
import type { DocumentSync, SyncState } from "../editor/sync/types";
import { useUiStore } from "../stores/ui";
import type { WorkspaceTreeEvent } from "../workspace/tauri-workspace";

const host = useTemplateRef<HTMLDivElement>("host");
const pane = useTemplateRef<HTMLElement>("pane");
const editorView = shallowRef<EditorView>();
let documentSync: DocumentSync | undefined;
let currentDocumentId = "welcome";
let currentPath: string | undefined;
let busy = false;
let unlistenExternalChanges: Unlisten | undefined;
const ui = useUiStore();
const scrollActivityTimers = new Map<HTMLElement, number>();
let resizePointerId: number | undefined;
let resizeStartX = 0;
let resizeStartWidth = 0;
let pendingSidebarWidth: number | undefined;
let resizeFrame = 0;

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

function createView(
  document: string,
  editable = true,
  documentPath?: string,
  documentId = currentDocumentId,
  deferTyporaGeometry = false,
): EditorView | undefined {
  if (!host.value) return;
  return createEditor({
    parent: host.value,
    document,
    editable,
    documentPath,
    documentId,
    themeId: ui.themeId,
    editorMode: ui.editorMode,
    deferTyporaGeometry,
    onOutlineChange(snapshot) {
      ui.outlineItems = snapshot.items;
      ui.activeOutlineId = snapshot.activeId;
    },
    onDocumentChange(update) {
      ui.isDirty = true;
      documentSync?.push(update);
    },
  });
}

watch(
  () => ui.themeId,
  (themeId) => {
    if (editorView.value) setEditorTheme(editorView.value, themeId);
  },
);

watch(
  () => ui.editorMode,
  (mode) => {
    if (editorView.value) setEditorMode(editorView.value, mode);
  },
);

watch(
  () => ui.sidebarVisible,
  async () => {
    await nextTick();
    requestEditorLayoutMeasure();
  },
);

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
  documentSync = await createDocumentSync({
    documentId: currentDocumentId,
    initialText: starterDocument,
    onSyncStateChange: reportSyncState,
  });
  editorView.value = createView(starterDocument);
  editorView.value?.focus();
}

async function openFile(): Promise<void> {
  if (busy) return;
  if (!isDesktopRuntime()) {
    ui.statusText = "文件操作仅在桌面端可用";
    return;
  }
  if (ui.isDirty && !window.confirm("当前文档尚未保存，仍要打开其他文件吗？")) {
    return;
  }

  let metadata: OpenDocumentMetadata | undefined;
  try {
    metadata = await chooseAndOpenMarkdownFile();
    if (!metadata) return;
    busy = true;
    if (currentPath) await unwatchDocument(currentDocumentId);
    await loadOpenedDocument(metadata);
    await watchDocument(metadata.documentId, metadata.path);
  } catch (error) {
    console.error("Failed to open document", error);
    ui.statusText = "打开失败";
    if (editorView.value) setEditorEditable(editorView.value, true);
  } finally {
    busy = false;
  }
}

async function openWorkspaceMarkdown(path: string): Promise<void> {
  if (busy || path === currentPath) return;
  if (ui.isDirty && !window.confirm("当前文档尚未保存，仍要打开其他文件吗？")) {
    return;
  }

  try {
    busy = true;
    const metadata = await openMarkdownPath(path);
    if (currentPath) await unwatchDocument(currentDocumentId);
    await loadOpenedDocument(metadata);
    await watchDocument(metadata.documentId, metadata.path);
    ui.selectedTreePath = metadata.path;
  } catch (error) {
    console.error("Failed to open workspace document", error);
    ui.statusText = "打开失败";
    if (editorView.value) setEditorEditable(editorView.value, true);
  } finally {
    busy = false;
  }
}

async function handleWorkspaceTreeEvent(event: WorkspaceTreeEvent): Promise<void> {
  if (event.kind === "rename" && event.oldPath) {
    try {
      const previousPath = currentPath;
      const relocatedPath = await relocateDocumentPath(
        currentDocumentId,
        event.oldPath,
        event.path,
      );
      if (!relocatedPath || !previousPath) return;
      await unwatchDocument(currentDocumentId);
      currentPath = relocatedPath;
      if (editorView.value) {
        setEditorDocumentContext(editorView.value, currentDocumentId, relocatedPath);
      }
      ui.activeTitle = fileNameFromPath(relocatedPath);
      ui.selectedTreePath = relocatedPath;
      await watchDocument(currentDocumentId, relocatedPath);
    } catch (error) {
      console.error("Failed to follow renamed workspace document", error);
      ui.hasExternalChange = true;
      ui.statusText = "文件重命名同步失败";
    }
  } else if (event.kind === "remove" && event.path === currentPath) {
    ui.hasExternalChange = true;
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
    const metadata = await openMarkdownPath(currentPath, currentDocumentId);
    await loadOpenedDocument(metadata);
  } catch (error) {
    console.error("Failed to reload document", error);
    ui.statusText = "重新载入失败";
  } finally {
    busy = false;
  }
}

async function loadOpenedDocument(metadata: OpenDocumentMetadata): Promise<void> {
  ui.statusText = "准备载入";
  await documentSync?.dispose();
  documentSync = undefined;
  editorView.value?.destroy();
  editorView.value = createView("", false, metadata.path, metadata.documentId, true);

  currentDocumentId = metadata.documentId;
  currentPath = metadata.path;
  ui.activeTitle = fileNameFromPath(metadata.path);
  ui.activeEncoding = metadata.encoding;
  ui.isDirty = false;
  ui.hasExternalChange = false;
  ui.outlineItems = [];
  ui.activeOutlineId = null;

  documentSync = await createDocumentSync({
    documentId: metadata.documentId,
    initialText: "",
    initializeDocument: false,
    initialRevision: metadata.revision,
    onSyncStateChange: reportSyncState,
  });

  await streamDocumentChunks(metadata, (chunk) => {
    if (!editorView.value) throw new Error("Editor was destroyed during file loading");
    appendDocumentChunk(editorView.value, chunk.text);
    const percent = metadata.chars === 0 ? 100 : Math.round((chunk.toChar / metadata.chars) * 100);
    ui.statusText = `正在载入 ${percent}%`;
  });

  if (editorView.value) {
    enableDeferredEditorGeometry(editorView.value);
    setEditorEditable(editorView.value, true);
    editorView.value.focus();
  }
  ui.statusText = `已载入 · ${formatBytes(metadata.bytes)}`;
}

async function saveFile(): Promise<void> {
  if (busy) return;
  if (!isDesktopRuntime()) {
    ui.statusText = "文件操作仅在桌面端可用";
    return;
  }

  try {
    if (
      ui.hasExternalChange &&
      !window.confirm("文件已被其他程序修改。继续保存将覆盖外部更改，是否继续？")
    ) {
      return;
    }
    busy = true;
    ui.statusText = "正在保存";
    await documentSync?.flush();
    const path = await chooseMarkdownSavePath(currentPath);
    if (!path) {
      ui.statusText = "已取消保存";
      return;
    }
    const shouldStartWatching = !currentPath;
    await saveDocument(currentDocumentId, path);
    if (shouldStartWatching) await watchDocument(currentDocumentId, path);
    currentPath = path;
    if (editorView.value) {
      setEditorDocumentContext(editorView.value, currentDocumentId, path);
    }
    ui.activeTitle = fileNameFromPath(path);
    ui.activeEncoding = "UTF-8";
    ui.isDirty = false;
    ui.hasExternalChange = false;
    ui.statusText = "已保存";
  } catch (error) {
    console.error("Failed to save document", error);
    ui.statusText = "保存失败";
  } finally {
    busy = false;
  }
}

function handleExternalChange(change: ExternalDocumentChange): void {
  if (change.documentId !== currentDocumentId) return;
  ui.hasExternalChange = true;
  ui.statusText = "文件已在外部修改";
}

function handleGlobalShortcut(event: KeyboardEvent): void {
  if (event.isComposing || (!event.metaKey && !event.ctrlKey)) return;
  if (event.key.toLowerCase() === "s") {
    event.preventDefault();
    void saveFile();
  } else if (event.key.toLowerCase() === "o") {
    event.preventDefault();
    void openFile();
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

onMounted(async () => {
  window.addEventListener("keydown", handleGlobalShortcut);
  window.addEventListener("zphyr-asset-error", handleAssetError);
  unlistenExternalChanges = await listenForExternalDocumentChanges(handleExternalChange);
  await initializeWelcome();
  const requestedFile = new URLSearchParams(window.location.search).get("openFile");
  if (requestedFile) await openWorkspaceMarkdown(requestedFile);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleGlobalShortcut);
  window.removeEventListener("zphyr-asset-error", handleAssetError);
  unlistenExternalChanges?.();
  unlistenExternalChanges = undefined;
  if (currentPath && isDesktopRuntime()) void unwatchDocument(currentDocumentId);
  void documentSync?.dispose();
  documentSync = undefined;
  editorView.value?.destroy();
  editorView.value = undefined;
  if (resizeFrame) window.cancelAnimationFrame(resizeFrame);
  for (const timer of scrollActivityTimers.values()) window.clearTimeout(timer);
  scrollActivityTimers.clear();
});

defineExpose({ openFile, reloadFile, saveFile });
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
        <span class="statusbar__sync" :class="{ 'is-dirty': ui.isDirty }">
          {{ ui.isDirty ? "未保存" : ui.statusText }}
        </span>
        <span>{{ ui.activeEncoding }}</span>
        <span>Markdown</span>
        <span>{{ ui.editorMode === "typora" ? "所见即所得" : "源码" }}</span>
      </footer>
    </div>
  </section>
</template>

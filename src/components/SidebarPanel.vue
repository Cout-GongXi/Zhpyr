<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from "vue";
import type { OutlineItem } from "../editor/typora-mode/outline";
import { useUiStore } from "../stores/ui";
import {
  chooseWorkspaceRoot,
  createWorkspaceDirectory,
  createWorkspaceFile,
  copyWorkspacePath,
  deleteWorkspaceEntry,
  duplicateWorkspaceFile,
  listenForWorkspaceTreeEvents,
  listWorkspaceDirectory,
  openWorkspaceEntryDefault,
  openWorkspaceWindow,
  renameWorkspaceEntry,
  revealWorkspaceEntry,
  setWorkspaceRoot,
  showWorkspaceEntryProperties,
  type UnlistenWorkspace,
  type WorkspaceNode,
  type WorkspaceTreeEvent,
} from "../workspace/tauri-workspace";
import { requestAppInput } from "../ui/input-dialog";
import {
  showWorkspaceNodeMenu,
  type WorkspaceMenuAction,
} from "../workspace/context-menu";
import folderClosedIcon from "../assets/icons/folder-closed.png";
import folderOpenIcon from "../assets/icons/folder-open.png";
import folderOpeningIcon from "../assets/icons/folder-opening.gif";
import markdownFileIcon from "../assets/icons/markdown-file.png";

interface VisibleWorkspaceNode {
  node: WorkspaceNode;
  depth: number;
}

const emit = defineEmits<{
  openMarkdown: [path: string];
  selectOutline: [item: OutlineItem];
  workspaceEvent: [event: WorkspaceTreeEvent];
}>();

const ui = useUiStore();
const treeChildren = shallowRef<Record<string, WorkspaceNode[]>>({});
const loadingDirectories = new Set<string>();
const pendingRefreshDirectories = new Set<string>();
let unlistenWorkspace: UnlistenWorkspace | undefined;
let refreshTimer = 0;
let registeredWorkspaceRoot: string | null = null;

const visibleWorkspaceNodes = computed<VisibleWorkspaceNode[]>(() => {
  const rows: VisibleWorkspaceNode[] = [];
  if (!ui.workspaceRoot) return rows;

  const appendChildren = (parent: string, depth: number): void => {
    for (const node of treeChildren.value[parent] ?? []) {
      rows.push({ node, depth });
      if (node.isDirectory && ui.expandedDirectories.includes(node.path)) {
        appendChildren(node.path, depth + 1);
      }
    }
  };
  appendChildren(ui.workspaceRoot, 0);
  return rows;
});

const workspaceName = computed(() => {
  if (!ui.workspaceRoot) return "";
  return ui.workspaceRoot.split(/[\\/]/).filter(Boolean).at(-1) ?? ui.workspaceRoot;
});

function workspaceIcon(node: WorkspaceNode): string {
  if (!node.isDirectory) return markdownFileIcon;
  return ui.expandedDirectories.includes(node.path) ? folderOpenIcon : folderClosedIcon;
}

function workspaceOpeningIcon(node: WorkspaceNode): string | null {
  if (!node.isDirectory || !ui.expandedDirectories.includes(node.path)) return null;
  return folderOpeningIcon;
}

async function selectWorkspace(): Promise<void> {
  try {
    const root = await chooseWorkspaceRoot();
    if (!root) {
      ui.statusText = "工作目录仅在桌面端可用";
      return;
    }
    registeredWorkspaceRoot = root.path;
    ui.workspaceRoot = root.path;
    ui.selectedTreePath = null;
    ui.expandedDirectories = [];
    treeChildren.value = {};
    await loadDirectory(root.path, true);
    ui.statusText = `工作目录 · ${root.name}`;
  } catch (error) {
    console.error("Failed to select workspace", error);
    ui.statusText = "工作目录打开失败";
  }
}

async function loadDirectory(path: string, force = false): Promise<void> {
  if ((!force && treeChildren.value[path]) || loadingDirectories.has(path)) return;
  loadingDirectories.add(path);
  try {
    const nodes = await listWorkspaceDirectory(path);
    treeChildren.value = { ...treeChildren.value, [path]: nodes };
  } catch (error) {
    console.error("Failed to list workspace directory", error);
    ui.statusText = "目录读取失败";
  } finally {
    loadingDirectories.delete(path);
  }
}

async function toggleDirectory(node: WorkspaceNode): Promise<void> {
  ui.selectedTreePath = node.path;
  if (ui.expandedDirectories.includes(node.path)) {
    ui.expandedDirectories = ui.expandedDirectories.filter(
      (path) => path !== node.path,
    );
    return;
  }
  ui.expandedDirectories = [...ui.expandedDirectories, node.path];
  await loadDirectory(node.path);
}

function activateNode(node: WorkspaceNode): void {
  if (node.isDirectory) {
    void toggleDirectory(node);
  } else if (node.isMarkdown) {
    emit("openMarkdown", node.path);
  } else {
    ui.selectedTreePath = node.path;
    void openWorkspaceEntryDefault(node.path);
  }
}

async function createEntry(parent: string, directory: boolean): Promise<void> {
  const name = await requestAppInput({
    title: directory ? "新建文件夹" : "新建文件",
    label: directory ? "文件夹名称" : "文件名称",
    value: directory ? "新建文件夹" : "untitled.md",
    confirmText: "创建",
  });
  if (!name) return;
  if (directory) await createWorkspaceDirectory(parent, name);
  else await createWorkspaceFile(parent, name);
  await loadDirectory(parent, true);
}

async function renameNode(node: WorkspaceNode): Promise<void> {
  const newName = await requestAppInput({
    title: "重命名",
    label: "新名称",
    value: node.name,
  });
  if (!newName || newName === node.name) return;
  const renamed = await renameWorkspaceEntry(node.path, newName);
  ui.selectedTreePath = renamed.path;
  if (node.isDirectory && ui.workspaceRoot) {
    ui.expandedDirectories = [];
    treeChildren.value = {};
    await loadDirectory(ui.workspaceRoot, true);
  } else {
    await loadDirectory(node.parentPath, true);
  }
}

async function deleteNode(node: WorkspaceNode): Promise<void> {
  if (!window.confirm(`确定将“${node.name}”移入系统废纸篓吗？`)) return;
  await deleteWorkspaceEntry(node.path);
  ui.selectedTreePath = null;
  ui.expandedDirectories = ui.expandedDirectories.filter((path) => path !== node.path);
  await loadDirectory(node.parentPath, true);
}

async function runNodeAction(action: WorkspaceMenuAction, node: WorkspaceNode): Promise<void> {
  try {
    const parent = node.isDirectory ? node.path : node.parentPath;
    if (action === "open") activateNode(node);
    else if (action === "new-window" && ui.workspaceRoot) {
      await openWorkspaceWindow(node.isDirectory ? node.path : ui.workspaceRoot, node.isDirectory ? undefined : node.path);
    } else if (action === "new-file") await createEntry(parent, false);
    else if (action === "new-directory") await createEntry(parent, true);
    else if (action === "duplicate") {
      await duplicateWorkspaceFile(node.path);
      await loadDirectory(node.parentPath, true);
    } else if (action === "rename") await renameNode(node);
    else if (action === "delete") await deleteNode(node);
    else if (action === "properties") await showWorkspaceEntryProperties(node.path);
    else if (action === "copy-path") await copyWorkspacePath(node.path);
    else if (action === "reveal") await revealWorkspaceEntry(node.path);
    ui.statusText = "工作目录已更新";
  } catch (error) {
    console.error("Workspace operation failed", error);
    ui.statusText = "工作目录操作失败";
  }
}

async function showNodeMenu(event: MouseEvent, node: WorkspaceNode): Promise<void> {
  event.preventDefault();
  ui.selectedTreePath = node.path;
  await showWorkspaceNodeMenu(node, runNodeAction);
}

function handleWorkspaceEvent(event: WorkspaceTreeEvent): void {
  emit("workspaceEvent", event);
  if (event.kind === "rename" && ui.selectedTreePath === event.oldPath) {
    ui.selectedTreePath = event.path;
  } else if (event.kind === "remove" && ui.selectedTreePath === event.path) {
    ui.selectedTreePath = null;
  }
  scheduleDirectoryRefresh(event.parentPath);
  if (event.oldParentPath) scheduleDirectoryRefresh(event.oldParentPath);
}

function scheduleDirectoryRefresh(path: string): void {
  if (!treeChildren.value[path]) return;
  pendingRefreshDirectories.add(path);
  if (refreshTimer) return;
  refreshTimer = window.setTimeout(() => {
    refreshTimer = 0;
    const directories = [...pendingRefreshDirectories];
    pendingRefreshDirectories.clear();
    for (const directory of directories) void loadDirectory(directory, true);
  }, 80);
}

onMounted(async () => {
  unlistenWorkspace = await listenForWorkspaceTreeEvents(handleWorkspaceEvent);
  const requestedRoot = new URLSearchParams(window.location.search).get("workspaceRoot");
  if (requestedRoot) {
    const root = await setWorkspaceRoot(requestedRoot);
    registeredWorkspaceRoot = root.path;
    ui.workspaceRoot = root.path;
  }
  if (ui.workspaceRoot) await loadDirectory(ui.workspaceRoot, true);
});

watch(
  () => ui.workspaceRoot,
  async (root, previousRoot) => {
    if (!root) {
      registeredWorkspaceRoot = null;
      treeChildren.value = {};
      ui.expandedDirectories = [];
      return;
    }
    if (root === previousRoot) return;
    try {
      const restored = root === registeredWorkspaceRoot
        ? { path: root }
        : await setWorkspaceRoot(root);
      registeredWorkspaceRoot = restored.path;
      if (restored.path !== ui.workspaceRoot) ui.workspaceRoot = restored.path;
      treeChildren.value = {};
      ui.expandedDirectories = [];
      await loadDirectory(restored.path, true);
    } catch (error) {
      console.error("Failed to restore workspace", error);
      ui.statusText = "工作目录恢复失败";
    }
  },
);

onBeforeUnmount(() => {
  unlistenWorkspace?.();
  if (refreshTimer) window.clearTimeout(refreshTimer);
});
</script>

<template>
  <aside class="outline-sidebar" aria-label="侧栏" :aria-hidden="!ui.sidebarVisible">
    <div class="sidebar-brand">Zphyr</div>
    <div class="sidebar-tabs" role="tablist" aria-label="侧栏视图">
      <button
        type="button"
        role="tab"
        :aria-selected="ui.sidebarTab === 'files'"
        :class="{ 'is-active': ui.sidebarTab === 'files' }"
        @click="ui.sidebarTab = 'files'"
      >
        文件
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="ui.sidebarTab === 'outline'"
        :class="{ 'is-active': ui.sidebarTab === 'outline' }"
        @click="ui.sidebarTab = 'outline'"
      >
        大纲
      </button>
    </div>

    <section v-if="ui.sidebarTab === 'files'" class="workspace-panel" role="tabpanel">
      <div class="workspace-toolbar">
        <button type="button" title="选择工作目录" @click="selectWorkspace">
          选择目录
        </button>
      </div>
      <div v-if="ui.workspaceRoot" class="workspace-root" :title="ui.workspaceRoot">
        {{ workspaceName }}
      </div>
      <div v-if="!ui.workspaceRoot" class="sidebar-empty">尚未选择工作目录</div>
      <div v-else class="document-tree" role="tree" aria-label="工作区文件">
        <button
          v-for="row in visibleWorkspaceNodes"
          :key="row.node.path"
          type="button"
          role="treeitem"
          class="workspace-tree__item"
          :class="{
            'is-selected': row.node.path === ui.selectedTreePath,
            'is-directory': row.node.isDirectory,
            'is-muted': !row.node.isDirectory && !row.node.isMarkdown,
          }"
          :aria-expanded="row.node.isDirectory ? ui.expandedDirectories.includes(row.node.path) : undefined"
          :aria-selected="row.node.path === ui.selectedTreePath"
          :style="{ '--tree-depth': row.depth }"
          :title="row.node.path"
          @click="activateNode(row.node)"
          @contextmenu="showNodeMenu($event, row.node)"
        >
          <span class="workspace-tree__chevron" aria-hidden="true">
            {{ row.node.isDirectory ? (ui.expandedDirectories.includes(row.node.path) ? "⌄" : "›") : "" }}
          </span>
          <span
            class="workspace-tree__kind"
            :class="row.node.isDirectory ? 'is-folder' : 'is-file'"
            aria-hidden="true"
          >
            <img
              :key="`${row.node.path}:${ui.expandedDirectories.includes(row.node.path)}`"
              :src="workspaceIcon(row.node)"
              alt=""
            >
            <img
              v-if="workspaceOpeningIcon(row.node)"
              class="workspace-tree__opening-icon"
              :src="workspaceOpeningIcon(row.node) ?? undefined"
              alt=""
            >
          </span>
          <span class="workspace-tree__label">{{ row.node.name }}</span>
        </button>
      </div>
    </section>

    <section v-else class="outline-panel" role="tabpanel">
      <div v-if="ui.outlineItems.length === 0" class="sidebar-empty">当前文档没有标题</div>
      <button
        v-for="item in ui.outlineItems"
        :key="item.id"
        type="button"
        class="outline-sidebar__item"
        :class="{ 'is-active': item.id === ui.activeOutlineId }"
        :style="{ '--outline-level': item.level }"
        :title="item.title"
        @click="emit('selectOutline', item)"
      >
        {{ item.title }}
      </button>
    </section>
  </aside>
</template>

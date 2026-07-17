<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import {
  NButton,
  NDropdown,
  NInput,
  NTabPane,
  NTabs,
  NTooltip,
  NTree,
  type DropdownOption,
  type TreeOption,
} from "naive-ui";
import type { AtomicOutlineItem } from "@zphyr/atomic-editor";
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
  moveWorkspaceEntry,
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
import { confirmUi } from "../ui/feedback";
import type { WorkspaceMenuAction } from "../workspace/context-menu";
import folderClosedIcon from "../assets/icons/folder-closed.png";
import folderOpenIcon from "../assets/icons/folder-open.png";
import markdownFileIcon from "../assets/icons/markdown-file.png";

interface WorkspaceTreeOption extends TreeOption { rawNode: WorkspaceNode }
interface OutlineTreeOption extends TreeOption { rawItem: AtomicOutlineItem }

const emit = defineEmits<{
  openMarkdown: [path: string];
  selectOutline: [item: AtomicOutlineItem];
  workspaceEvent: [event: WorkspaceTreeEvent];
}>();
const props = defineProps<{
  outlineItems: readonly AtomicOutlineItem[];
  activeOutlineId: string | null;
}>();
const ui = useUiStore();
const activeView = ref<"files" | "outline">("files");
const treeChildren = shallowRef<Record<string, WorkspaceNode[]>>({});
const loadingDirectories = new Set<string>();
const pendingRefreshDirectories = new Set<string>();
let unlistenWorkspace: UnlistenWorkspace | undefined;
let refreshTimer = 0;
let registeredWorkspaceRoot: string | null = null;
const editingPath = ref<string | null>(null);
const editingName = ref("");
const creating = ref<{ parent: string; directory: boolean } | null>(null);
const draggingNode = ref<WorkspaceNode | null>(null);
let hoverExpandTimer = 0;

const workspaceName = computed(() => {
  if (!ui.workspaceRoot) return "";
  return ui.workspaceRoot.split(/[\\/]/).filter(Boolean).at(-1) ?? ui.workspaceRoot;
});

function buildWorkspaceChildren(parent: string): WorkspaceTreeOption[] {
  return (treeChildren.value[parent] ?? []).map((node) => ({
    key: node.path,
    label: node.name,
    isLeaf: !node.isDirectory,
    rawNode: node,
    children: node.isDirectory && treeChildren.value[node.path]
      ? buildWorkspaceChildren(node.path)
      : undefined,
  }));
}

const workspaceTreeData = computed<WorkspaceTreeOption[]>(() =>
  ui.workspaceRoot ? buildWorkspaceChildren(ui.workspaceRoot) : [],
);

const outlineTreeData = computed<OutlineTreeOption[]>(() => {
  const roots: OutlineTreeOption[] = [];
  const stack: Array<{ level: number; children: OutlineTreeOption[] }> = [{ level: 0, children: roots }];
  for (const item of props.outlineItems) {
    while (stack.length > 1 && stack.at(-1)!.level >= item.level) stack.pop();
    const node: OutlineTreeOption = { key: item.id, label: item.title, rawItem: item, children: [] };
    stack.at(-1)!.children.push(node);
    stack.push({ level: item.level, children: node.children as OutlineTreeOption[] });
  }
  return roots;
});

const menuVisible = ref(false);
const menuX = ref(0);
const menuY = ref(0);
const menuNode = ref<WorkspaceNode | null>(null);
const menuOptions = computed<DropdownOption[]>(() => {
  const node = menuNode.value;
  if (!node) return [
    { label: "新建 Markdown 文档", key: "new-file" },
    { label: "新建文件夹", key: "new-directory" },
    { type: "divider", key: "d0" },
    { label: "重新载入", key: "reload" },
  ];
  const common: DropdownOption[] = [
    { label: "在新窗口中打开", key: "new-window" },
    { label: "新建文件", key: "new-file" },
    { label: "新建文件夹", key: "new-directory" },
  ];
  return node.isDirectory
    ? [...common, { type: "divider", key: "d0" }, { label: "重命名", key: "rename" }, { label: "删除", key: "delete" }, { type: "divider", key: "d1" }, { label: "显示文件属性", key: "properties" }, { label: "复制文件路径", key: "copy-path" }, { label: "打开文件位置", key: "reveal" }]
    : [{ label: "打开", key: "open" }, ...common, { label: "创建副本", key: "duplicate" }, { type: "divider", key: "d0" }, { label: "重命名", key: "rename" }, { label: "删除", key: "delete" }, { type: "divider", key: "d1" }, { label: "显示文件属性", key: "properties" }, { label: "复制文件路径", key: "copy-path" }, { label: "打开文件位置", key: "reveal" }];
});

async function selectWorkspace(): Promise<void> {
  try {
    const root = await chooseWorkspaceRoot();
    if (!root) { ui.statusText = "工作目录仅在桌面端可用"; return; }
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
    treeChildren.value = { ...treeChildren.value, [path]: await listWorkspaceDirectory(path) };
  } catch (error) {
    console.error("Failed to list workspace directory", error);
    ui.statusText = "目录读取失败";
  } finally { loadingDirectories.delete(path); }
}

function updateExpanded(keys: Array<string | number>): void {
  ui.expandedDirectories = keys.map(String);
}

async function loadWorkspaceTreeOption(option: TreeOption): Promise<void> {
  const node = (option as WorkspaceTreeOption).rawNode;
  if (node?.isDirectory) await loadDirectory(node.path);
}

function activateNode(node: WorkspaceNode): void {
  ui.selectedTreePath = node.path;
  if (node.isDirectory) {
    const expanded = ui.expandedDirectories.includes(node.path);
    updateExpanded(expanded
      ? ui.expandedDirectories.filter((path) => path !== node.path)
      : [...ui.expandedDirectories, node.path]);
  } else if (node.isMarkdown) emit("openMarkdown", node.path);
  else void openWorkspaceEntryDefault(node.path);
}

async function createEntry(parent: string, directory: boolean): Promise<void> {
  creating.value = { parent, directory };
  editingName.value = directory ? "新建文件夹" : "未命名.md";
  await nextTick();
  document.querySelector<HTMLInputElement>(".workspace-inline-input input")?.select();
}

async function renameNode(node: WorkspaceNode): Promise<void> {
  editingPath.value = node.path;
  editingName.value = node.name;
  await nextTick();
  document.querySelector<HTMLInputElement>(".workspace-tree__rename input")?.select();
}

async function commitInlineEdit(): Promise<void> {
  const name = editingName.value.trim();
  if (!name) return;
  if (creating.value) {
    const { parent, directory } = creating.value;
    if (directory) await createWorkspaceDirectory(parent, name);
    else await createWorkspaceFile(parent, name);
    creating.value = null;
    await loadDirectory(parent, true);
    return;
  }
  const node = Object.values(treeChildren.value).flat().find((entry) => entry.path === editingPath.value);
  if (!node || name === node.name) { editingPath.value = null; return; }
  const renamed = await renameWorkspaceEntry(node.path, name);
  ui.selectedTreePath = renamed.path;
  if (node.isDirectory && ui.workspaceRoot) {
    ui.expandedDirectories = [];
    treeChildren.value = {};
    await loadDirectory(ui.workspaceRoot, true);
  } else await loadDirectory(node.parentPath, true);
  editingPath.value = null;
}

function cancelInlineEdit(): void {
  editingPath.value = null;
  creating.value = null;
}

async function deleteNode(node: WorkspaceNode): Promise<void> {
  if (!await confirmUi({ title: "删除文件", content: `确定将“${node.name}”移入系统废纸篓吗？`, confirmText: "删除", danger: true })) return;
  await deleteWorkspaceEntry(node.path);
  ui.selectedTreePath = null;
  ui.expandedDirectories = ui.expandedDirectories.filter((path) => path !== node.path);
  await loadDirectory(node.parentPath, true);
}

async function runNodeAction(action: WorkspaceMenuAction, node: WorkspaceNode): Promise<void> {
  try {
    const parent = node.isDirectory ? node.path : node.parentPath;
    if (action === "open") activateNode(node);
    else if (action === "new-window" && ui.workspaceRoot) await openWorkspaceWindow(node.isDirectory ? node.path : ui.workspaceRoot, node.isDirectory ? undefined : node.path);
    else if (action === "new-file") await createEntry(parent, false);
    else if (action === "new-directory") await createEntry(parent, true);
    else if (action === "duplicate") { await duplicateWorkspaceFile(node.path); await loadDirectory(node.parentPath, true); }
    else if (action === "rename") await renameNode(node);
    else if (action === "delete") await deleteNode(node);
    else if (action === "properties") await showWorkspaceEntryProperties(node.path);
    else if (action === "copy-path") await copyWorkspacePath(node.path);
    else if (action === "reveal") await revealWorkspaceEntry(node.path);
    ui.statusText = "工作目录已更新";
  } catch (error) { console.error("Workspace operation failed", error); ui.statusText = "工作目录操作失败"; }
}

async function runRootAction(key: string | number): Promise<void> {
  if (!ui.workspaceRoot) return;
  if (key === "new-file") await createEntry(ui.workspaceRoot, false);
  else if (key === "new-directory") await createEntry(ui.workspaceRoot, true);
  else if (key === "reload") {
    treeChildren.value = {};
    await loadDirectory(ui.workspaceRoot, true);
  }
}

function workspaceNodeProps({ option }: { option: TreeOption }): Record<string, unknown> {
  const node = (option as WorkspaceTreeOption).rawNode;
  return {
    onContextmenu: (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("input, textarea")) return;
      event.preventDefault();
      event.stopPropagation();
      ui.selectedTreePath = node.path;
      menuNode.value = node;
      menuX.value = event.clientX;
      menuY.value = event.clientY;
      menuVisible.value = true;
    },
    ondblclick: () => activateNode(node),
    draggable: true,
    ondragstart: (event: DragEvent) => {
      draggingNode.value = node;
      event.dataTransfer?.setData("application/x-zphyr-workspace-path", node.path);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    },
    ondragover: (event: DragEvent) => {
      if (!draggingNode.value) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      if (node.isDirectory && !ui.expandedDirectories.includes(node.path) && !hoverExpandTimer) {
        hoverExpandTimer = window.setTimeout(() => {
          hoverExpandTimer = 0;
          updateExpanded([...ui.expandedDirectories, node.path]);
          void loadDirectory(node.path);
        }, 600);
      }
    },
    ondragleave: () => { if (hoverExpandTimer) window.clearTimeout(hoverExpandTimer); hoverExpandTimer = 0; },
    ondrop: async (event: DragEvent) => {
      event.preventDefault();
      if (hoverExpandTimer) window.clearTimeout(hoverExpandTimer);
      hoverExpandTimer = 0;
      const source = draggingNode.value;
      draggingNode.value = null;
      if (!source) return;
      const targetDirectory = node.isDirectory ? node.path : node.parentPath;
      try {
        const moved = await moveWorkspaceEntry(source.path, targetDirectory);
        emit("workspaceEvent", {
          kind: "rename", path: moved.path, parentPath: moved.parentPath,
          oldPath: source.path, oldParentPath: source.parentPath, isDirectory: source.isDirectory,
        });
        await Promise.all([loadDirectory(source.parentPath, true), loadDirectory(targetDirectory, true)]);
      } catch (error) {
        console.error("Failed to move workspace entry", error);
        ui.statusText = "移动失败：目标可能已存在同名项目";
      }
    },
  };
}

function showWorkspaceBackgroundMenu(event: MouseEvent): void {
  if (event.target instanceof Element && event.target.closest("input, textarea, .n-tree-node")) return;
  event.preventDefault();
  menuNode.value = null;
  menuX.value = event.clientX;
  menuY.value = event.clientY;
  menuVisible.value = true;
}

function renderWorkspaceLabel({ option }: { option: TreeOption }) {
  const node = (option as WorkspaceTreeOption).rawNode;
  if (editingPath.value !== node.path) return node.name;
  return h(NInput, {
    class: "workspace-tree__rename",
    size: "tiny",
    value: editingName.value,
    "onUpdate:value": (value: string) => { editingName.value = value; },
    onBlur: () => void commitInlineEdit().catch((error) => { console.error(error); ui.statusText = "重命名失败"; }),
    onKeydown: (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.key === "Enter") void commitInlineEdit();
      else if (event.key === "Escape") cancelInlineEdit();
    },
  });
}

function renderWorkspacePrefix({ option }: { option: TreeOption }) {
  const node = (option as WorkspaceTreeOption).rawNode;
  return h("img", { class: "workspace-tree__naive-icon", src: node.isDirectory ? (ui.expandedDirectories.includes(node.path) ? folderOpenIcon : folderClosedIcon) : markdownFileIcon, alt: "" });
}

function handleWorkspaceSelection(keys: Array<string | number>, options: Array<TreeOption | null>): void {
  const option = options[0] as WorkspaceTreeOption | undefined;
  if (option) activateNode(option.rawNode);
}

function handleWorkspaceEvent(event: WorkspaceTreeEvent): void {
  emit("workspaceEvent", event);
  if (event.kind === "rename" && ui.selectedTreePath === event.oldPath) ui.selectedTreePath = event.path;
  else if (event.kind === "remove" && ui.selectedTreePath === event.path) ui.selectedTreePath = null;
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

watch(() => ui.workspaceRoot, async (root, previousRoot) => {
  if (!root) { registeredWorkspaceRoot = null; treeChildren.value = {}; ui.expandedDirectories = []; return; }
  if (root === previousRoot) return;
  try {
    const restored = root === registeredWorkspaceRoot ? { path: root } : await setWorkspaceRoot(root);
    registeredWorkspaceRoot = restored.path;
    if (restored.path !== ui.workspaceRoot) ui.workspaceRoot = restored.path;
    treeChildren.value = {};
    ui.expandedDirectories = [];
    await loadDirectory(restored.path, true);
  } catch (error) { console.error("Failed to restore workspace", error); ui.statusText = "工作目录恢复失败"; }
});

onBeforeUnmount(() => { unlistenWorkspace?.(); if (refreshTimer) window.clearTimeout(refreshTimer); if (hoverExpandTimer) window.clearTimeout(hoverExpandTimer); });
</script>

<template>
  <aside class="outline-sidebar" aria-label="侧栏" :aria-hidden="!ui.sidebarVisible">
    <div class="sidebar-brand">Zphyr</div>
    <NTabs v-model:value="activeView" class="sidebar-tabs" type="segment" size="small" animated>
      <NTabPane name="files" tab="文件">
        <section class="workspace-panel" @contextmenu="showWorkspaceBackgroundMenu">
          <div class="workspace-toolbar">
            <NTooltip><template #trigger><NButton size="small" @click="selectWorkspace">选择目录</NButton></template>选择工作目录</NTooltip>
          </div>
          <div v-if="ui.workspaceRoot" class="workspace-root" :title="ui.workspaceRoot">{{ workspaceName }}</div>
          <NInput
            v-if="creating"
            v-model:value="editingName"
            class="workspace-inline-input"
            size="small"
            @click.stop
            @blur="commitInlineEdit"
            @keydown.enter.stop="commitInlineEdit"
            @keydown.esc.stop="cancelInlineEdit"
          />
          <div v-if="!ui.workspaceRoot" class="sidebar-empty">尚未选择工作目录</div>
          <NTree
            v-else
            class="document-tree"
            block-line virtual-scroll
            :data="workspaceTreeData"
            :expanded-keys="ui.expandedDirectories"
            :selected-keys="ui.selectedTreePath ? [ui.selectedTreePath] : []"
            :on-load="loadWorkspaceTreeOption"
            :node-props="workspaceNodeProps"
            :render-prefix="renderWorkspacePrefix"
            :render-label="renderWorkspaceLabel"
            @update:expanded-keys="updateExpanded"
            @update:selected-keys="handleWorkspaceSelection"
          />
        </section>
      </NTabPane>
      <NTabPane name="outline" tab="大纲">
        <section class="atomic-outline-panel" aria-label="文档大纲">
          <div v-if="props.outlineItems.length === 0" class="sidebar-empty">当前文档没有标题</div>
          <NTree
            v-else
            class="atomic-outline-tree"
            block-line default-expand-all
            :data="outlineTreeData"
            :selected-keys="props.activeOutlineId ? [props.activeOutlineId] : []"
            @update:selected-keys="(_keys, options) => options[0] && emit('selectOutline', (options[0] as OutlineTreeOption).rawItem)"
          />
        </section>
      </NTabPane>
    </NTabs>
    <NDropdown
      trigger="manual" placement="bottom-start"
      :x="menuX" :y="menuY" :show="menuVisible" :options="menuOptions"
      @select="(key) => { const node = menuNode; menuVisible = false; if (node) runNodeAction(key as WorkspaceMenuAction, node); else runRootAction(key) }"
      @clickoutside="menuVisible = false"
    />
  </aside>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { NDropdown, NTabPane, NTabs, type DropdownOption } from "naive-ui";
import type { DocumentTab } from "../session/models";
import type { TabMenuAction } from "../session/tab-actions";

const props = defineProps<{
  tabs: readonly DocumentTab[];
  activeTabId: string | null;
}>();

const emit = defineEmits<{
  select: [tabId: string];
  close: [tabId: string];
  tabMenuAction: [action: TabMenuAction, tab: DocumentTab];
  detach: [tab: DocumentTab, screenX: number, screenY: number];
}>();

const menuVisible = ref(false);
const menuX = ref(0);
const menuY = ref(0);
const menuTab = ref<DocumentTab | null>(null);
const tabbar = ref<HTMLElement | null>(null);
const tabWidth = ref(172);
let tabbarResizeObserver: ResizeObserver | null = null;
const TAB_MIN_WIDTH = 88;
const TAB_MAX_WIDTH = 172;
const TAB_GAP = 0;
const menuOptions = computed<DropdownOption[]>(() => {
  const index = menuTab.value
    ? props.tabs.findIndex((tab) => tab.id === menuTab.value?.id)
    : -1;
  return [
    { label: "关闭", key: "close" },
    { label: "关闭右侧标签", key: "close-right", disabled: index < 0 || index >= props.tabs.length - 1 },
    { label: "关闭所有标签", key: "close-all" },
    { type: "divider", key: "d0" },
    { label: "在新窗口中打开", key: "new-window" },
    { label: "创建副本", key: "duplicate" },
    { label: "重命名", key: "rename" },
    { label: "删除", key: "delete" },
    { type: "divider", key: "d1" },
    { label: "显示文件属性", key: "properties" },
    { label: "复制文件路径", key: "copy-path" },
    { label: "打开文件位置", key: "reveal" },
  ];
});

function showMenu(event: MouseEvent, tab: DocumentTab): void {
  event.preventDefault();
  event.stopPropagation();
  emit("select", tab.id);
  menuTab.value = tab;
  menuX.value = event.clientX;
  menuY.value = event.clientY;
  menuVisible.value = true;
}

function selectMenu(key: string | number): void {
  const tab = menuTab.value;
  menuVisible.value = false;
  if (tab) emit("tabMenuAction", key as TabMenuAction, tab);
}

function closeFromTabs(tabId: string | number): void {
  emit("close", String(tabId));
}

function finishTabDrag(event: DragEvent, tab: DocumentTab): void {
  const outside = event.clientX <= 0 || event.clientY <= 0 ||
    event.clientX >= window.innerWidth || event.clientY >= window.innerHeight;
  if (outside) emit("detach", tab, event.screenX, event.screenY);
}

function measureTabWidth(): void {
  const count = Math.max(1, props.tabs.length);
  const available = tabbar.value?.clientWidth ?? TAB_MAX_WIDTH;
  const sharedWidth = Math.floor((available - TAB_GAP * (count - 1)) / count);
  tabWidth.value = Math.min(TAB_MAX_WIDTH, Math.max(TAB_MIN_WIDTH, sharedWidth));
}

watch(
  () => props.tabs.length,
  () => void nextTick(measureTabWidth),
);

onMounted(() => {
  measureTabWidth();
  if (typeof ResizeObserver === "undefined" || !tabbar.value) return;
  tabbarResizeObserver = new ResizeObserver(measureTabWidth);
  tabbarResizeObserver.observe(tabbar.value);
});

onBeforeUnmount(() => tabbarResizeObserver?.disconnect());
</script>

<template>
  <nav
    ref="tabbar"
    class="document-tabbar"
    aria-label="打开的文档"
    :style="{ '--document-tab-width': `${tabWidth}px` }"
  >
    <NTabs
      class="document-tabbar__tabs"
      type="card"
      size="small"
      :tabs-padding="0"
      :value="props.activeTabId ?? undefined"
      :closable="true"
      @update:value="emit('select', String($event))"
      @close="closeFromTabs"
    >
      <NTabPane
        v-for="tab in props.tabs"
        :key="tab.id"
        :name="tab.id"
        :tab-props="{ 'aria-label': tab.title, title: tab.path ?? tab.title }"
        closable
        display-directive="show:lazy"
      >
        <template #tab>
          <span
            class="document-tab"
            :class="{ 'is-active': tab.id === props.activeTabId, 'has-conflict': tab.externalConflict }"
            :title="tab.path ?? tab.title"
            draggable="true"
            @dragend="finishTabDrag($event, tab)"
            @auxclick.middle.prevent="emit('close', tab.id)"
            @contextmenu="showMenu($event, tab)"
          >
            <span class="document-tab__state" aria-hidden="true">
              {{ tab.loading !== "idle" ? "◌" : tab.externalConflict ? "!" : tab.dirty ? "●" : "" }}
            </span>
            <span class="document-tab__title">{{ tab.title }}</span>
          </span>
        </template>
      </NTabPane>
    </NTabs>
    <NDropdown
      placement="bottom-start"
      trigger="manual"
      :x="menuX"
      :y="menuY"
      :show="menuVisible"
      :options="menuOptions"
      @select="selectMenu"
      @clickoutside="menuVisible = false"
    />
  </nav>
</template>

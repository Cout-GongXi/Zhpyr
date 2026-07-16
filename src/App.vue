<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watchEffect } from "vue";
import EditorPane from "./components/EditorPane.vue";
import DocumentTabBar from "./components/DocumentTabBar.vue";
import SettingsPanel from "./components/SettingsPanel.vue";
import { useUiStore } from "./stores/ui";
import { applyDocumentTheme } from "./theme";
import {
  INPUT_DIALOG_EVENT,
  type InputDialogEventDetail,
} from "./ui/input-dialog";
import { appCommands } from "./commands/registry";

const ui = useUiStore();
const inputDialog = ref<InputDialogEventDetail | null>(null);
const inputValue = ref("");
const inputElement = useTemplateRef<HTMLInputElement>("inputElement");
const editorPane = useTemplateRef<InstanceType<typeof EditorPane>>("editorPane");
const currentWindow = window.__TAURI_INTERNALS__
  ? import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
      getCurrentWindow(),
    )
  : null;

watchEffect(() => {
  applyDocumentTheme(ui.themeId);
  document.documentElement.dataset.editorFont = ui.fontFamily;
});

function isInteractiveTitlebarTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest("button, input, textarea, select, a, [role='button'], [data-no-drag]") !==
      null
  );
}

function handleTitlebarMouseDown(event: MouseEvent): void {
  if (
    event.button !== 0 ||
    event.detail > 1 ||
    isInteractiveTitlebarTarget(event.target) ||
    !window.__TAURI_INTERNALS__
  ) {
    return;
  }
  event.preventDefault();
  void currentWindow?.then((appWindow) => appWindow.startDragging()).catch((error) => {
    console.error("Failed to start native window drag", error);
  });
}

function handleTitlebarDoubleClick(event: MouseEvent): void {
  if (isInteractiveTitlebarTarget(event.target) || !window.__TAURI_INTERNALS__) return;
  event.preventDefault();
  void currentWindow?.then((appWindow) => appWindow.toggleMaximize()).catch((error) => {
    console.error("Failed to toggle window maximize state", error);
  });
}

function handleInputDialog(event: Event): void {
  const detail = (event as CustomEvent<InputDialogEventDetail>).detail;
  inputDialog.value?.resolve(null);
  inputDialog.value = detail;
  inputValue.value = detail.value ?? "";
  void nextTick(() => inputElement.value?.select());
}

function closeInputDialog(value: string | null): void {
  const request = inputDialog.value;
  if (!request) return;
  inputDialog.value = null;
  request.resolve(value?.trim() || null);
}

onMounted(() => window.addEventListener(INPUT_DIALOG_EVENT, handleInputDialog));
onBeforeUnmount(() => {
  window.removeEventListener(INPUT_DIALOG_EVENT, handleInputDialog);
  inputDialog.value?.resolve(null);
});
</script>

<template>
  <main
    class="app-shell"
    :class="{ 'is-sidebar-visible': ui.sidebarVisible }"
    :style="{ '--sidebar-width': `${ui.sidebarWidth}px` }"
  >
    <header
      class="titlebar"
      data-tauri-drag-region
      @mousedown="handleTitlebarMouseDown"
      @dblclick="handleTitlebarDoubleClick"
    >
      <DocumentTabBar
        :tabs="ui.documentTabs"
        :active-tab-id="ui.activeTabId"
        @select="editorPane?.activateTab"
        @close="editorPane?.closeTab"
        @tab-menu="editorPane?.showTabContextMenu"
      />
      <div class="titlebar__actions">
        <button
          type="button"
          class="titlebar__icon-button titlebar__new-document"
          title="新建文档"
          aria-label="新建文档"
          @click="appCommands.execute('file.new')"
        >
          <span aria-hidden="true">＋</span>
        </button>
        <button
          type="button"
          class="titlebar__icon-button titlebar__sidebar-toggle"
          :title="ui.sidebarVisible ? '收起侧栏' : '显示侧栏'"
          :aria-label="ui.sidebarVisible ? '收起侧栏' : '显示侧栏'"
          :aria-pressed="ui.sidebarVisible"
          @click="appCommands.execute('view.toggleSidebar')"
        >
          <span class="titlebar__sidebar-icon" aria-hidden="true"></span>
        </button>
        <button
          type="button"
          class="titlebar__icon-button"
          :title="ui.editorMode === 'typora' ? '切换到源码模式' : '切换到所见即所得模式'"
          :aria-label="ui.editorMode === 'typora' ? '切换到源码模式' : '切换到所见即所得模式'"
          :aria-pressed="ui.editorMode === 'source'"
          @click="appCommands.execute('view.toggleSourceMode')"
        >
          <span class="titlebar__source-icon" aria-hidden="true">&lt;/&gt;</span>
        </button>
        <button
          type="button"
          class="titlebar__icon-button"
          :title="ui.themeId === 'dark' ? '切换到白天模式' : '切换到暗黑模式'"
          :aria-label="ui.themeId === 'dark' ? '切换到白天模式' : '切换到暗黑模式'"
          @click="appCommands.execute('view.toggleTheme')"
        >
          <span aria-hidden="true">{{ ui.themeId === "dark" ? "☀" : "☾" }}</span>
        </button>
        <button
          type="button"
          class="titlebar__icon-button"
          title="设置"
          aria-label="设置"
          @click="appCommands.execute('app.openSettings')"
        >
          <span aria-hidden="true">⚙</span>
        </button>
      </div>
    </header>
    <EditorPane ref="editorPane" />
    <SettingsPanel v-if="ui.settingsVisible" />
    <div
      v-if="inputDialog"
      class="app-dialog-backdrop"
      role="presentation"
      @mousedown.self="closeInputDialog(null)"
    >
      <form class="app-input-dialog" role="dialog" aria-modal="true" @submit.prevent="closeInputDialog(inputValue)">
        <h2>{{ inputDialog.title }}</h2>
        <label>
          <span>{{ inputDialog.label }}</span>
          <input ref="inputElement" v-model="inputValue" type="text" autocomplete="off" @keydown.esc.prevent="closeInputDialog(null)" />
        </label>
        <div class="app-input-dialog__actions">
          <button type="button" @click="closeInputDialog(null)">取消</button>
          <button type="submit">{{ inputDialog.confirmText ?? "确定" }}</button>
        </div>
      </form>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, useTemplateRef, watchEffect } from "vue";
import {
  darkTheme,
  NButton,
  NConfigProvider,
  NDialogProvider,
  NIcon,
  NMessageProvider,
  NModalProvider,
  NTooltip,
  zhCN,
} from "naive-ui";
import {
  AddOutline,
  AlbumsOutline,
  CodeSlashOutline,
  EyeOutline,
  MenuOutline,
  MoonOutline,
  SettingsOutline,
  SunnyOutline,
} from "@vicons/ionicons5";
import EditorPane from "./components/EditorPane.vue";
import DocumentTabBar from "./components/DocumentTabBar.vue";
import SettingsPanel from "./components/SettingsPanel.vue";
import UiFeedbackHost from "./components/UiFeedbackHost.vue";
import AppContextMenu from "./components/AppContextMenu.vue";
import { useUiStore } from "./stores/ui";
import { applyDocumentTheme, naiveThemeOverrides } from "./theme";
import { appCommands } from "./commands/registry";

const ui = useUiStore();
const editorPane = useTemplateRef<InstanceType<typeof EditorPane>>("editorPane");
const currentWindow = window.__TAURI_INTERNALS__
  ? import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow())
  : null;
const isMacDesktop = /Mac/i.test(navigator.platform || navigator.userAgent);
const naiveTheme = computed(() => (ui.colorMode === "dark" ? darkTheme : null));
const themeOverrides = computed(() => naiveThemeOverrides(ui.themeId));
const safeFontFallback = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif';

function editorFontStack(value: string): string {
  if (value === "system" || !value.trim()) return safeFontFallback;
  const family = value.trim().slice(0, 100).replace(/["\\;\r\n]/g, "");
  return family ? `"${family}", ${safeFontFallback}` : safeFontFallback;
}

watchEffect(() => {
  applyDocumentTheme(ui.themeId);
  document.documentElement.dataset.editorFont = ui.fontFamily;
  const fontStack = editorFontStack(ui.fontFamily);
  document.documentElement.style.setProperty("--editor-font", fontStack);
  document.documentElement.style.setProperty("--atomic-editor-font", fontStack);
  document.documentElement.style.setProperty("--heading-font", fontStack);
  const fontSize = Number.isFinite(ui.fontSize) ? Math.min(32, Math.max(12, ui.fontSize)) : 17;
  const zoom = Number.isFinite(ui.documentZoom) ? Math.min(200, Math.max(50, ui.documentZoom)) : 100;
  document.documentElement.style.setProperty("--editor-body-size", `${fontSize}px`);
  document.documentElement.style.setProperty("--editor-zoom", String(zoom / 100));
  document.documentElement.style.setProperty("--atomic-editor-body-size", `calc(${fontSize}px * ${zoom / 100})`);
});

function isInteractiveTitlebarTarget(target: EventTarget | null): boolean {
  return target instanceof Element &&
    target.closest("button, input, textarea, select, a, [role='button'], [data-no-drag]") !== null;
}

function handleTitlebarMouseDown(event: MouseEvent): void {
  if (
    event.button !== 0 ||
    event.detail > 1 ||
    isInteractiveTitlebarTarget(event.target) ||
    !window.__TAURI_INTERNALS__
  ) return;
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
</script>

<template>
  <NConfigProvider
    class="app-provider"
    :theme="naiveTheme"
    :theme-overrides="themeOverrides"
    :locale="zhCN"
  >
    <NDialogProvider>
      <NMessageProvider placement="bottom-right">
        <NModalProvider>
          <main
            class="app-shell"
            :class="{ 'is-sidebar-visible': ui.sidebarVisible, 'is-macos': isMacDesktop }"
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
                @tab-menu-action="editorPane?.runTabContextAction"
                @detach="editorPane?.detachTab"
              />
              <div class="titlebar__actions" data-no-drag>
                <NTooltip trigger="hover"><template #trigger>
                  <NButton quaternary class="titlebar-action" aria-label="新建文档" @click="appCommands.execute('file.new')">
                    <template #icon><NIcon><AddOutline /></NIcon></template>
                  </NButton>
                </template>新建文档</NTooltip>
                <NTooltip trigger="hover"><template #trigger>
                  <NButton
                    quaternary class="titlebar-action"
                    :aria-label="ui.sidebarVisible ? '收起侧栏' : '显示侧栏'"
                    :aria-pressed="ui.sidebarVisible"
                    @click="appCommands.execute('view.toggleSidebar')"
                  ><template #icon><NIcon><AlbumsOutline v-if="ui.sidebarVisible" /><MenuOutline v-else /></NIcon></template></NButton>
                </template>{{ ui.sidebarVisible ? "收起侧栏" : "显示侧栏" }}</NTooltip>
                <NTooltip trigger="hover"><template #trigger>
                  <NButton
                    quaternary class="titlebar-action"
                    :aria-label="ui.editorMode === 'wysiwyg' ? '切换到源码模式' : '切换到所见即所得模式'"
                    :aria-pressed="ui.editorMode === 'source'"
                    @click="appCommands.execute('view.toggleSourceMode')"
                  ><template #icon><NIcon><CodeSlashOutline v-if="ui.editorMode === 'wysiwyg'" /><EyeOutline v-else /></NIcon></template></NButton>
                </template>{{ ui.editorMode === "wysiwyg" ? "切换到源码模式" : "切换到所见即所得模式" }}</NTooltip>
                <NTooltip trigger="hover"><template #trigger>
                  <NButton
                    quaternary class="titlebar-action"
                    :aria-label="ui.colorMode === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
                    @click="appCommands.execute('view.toggleTheme')"
                  ><template #icon><NIcon><SunnyOutline v-if="ui.colorMode === 'dark'" /><MoonOutline v-else /></NIcon></template></NButton>
                </template>{{ ui.colorMode === "dark" ? "切换到浅色模式" : "切换到深色模式" }}</NTooltip>
                <NTooltip trigger="hover"><template #trigger>
                  <NButton quaternary class="titlebar-action" aria-label="设置" @click="appCommands.execute('app.openSettings')">
                    <template #icon><NIcon><SettingsOutline /></NIcon></template>
                  </NButton>
                </template>设置</NTooltip>
              </div>
            </header>
            <EditorPane ref="editorPane" />
            <SettingsPanel v-if="ui.settingsVisible" />
            <UiFeedbackHost />
            <AppContextMenu />
          </main>
        </NModalProvider>
      </NMessageProvider>
    </NDialogProvider>
  </NConfigProvider>
</template>

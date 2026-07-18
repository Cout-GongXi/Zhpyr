<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useTemplateRef, watchEffect } from "vue";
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
import { applyDocumentTheme, naiveThemeOverrides, themeDefinition } from "./theme";
import { appCommands } from "./commands/registry";
import {
  editorFontStack,
  importedFontAvailable,
  listenForImportedFontChanges,
  refreshImportedFonts,
} from "./editor/fonts";

const ui = useUiStore();
const editorPane = useTemplateRef<InstanceType<typeof EditorPane>>("editorPane");
const currentWindow = window.__TAURI_INTERNALS__
  ? import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow())
  : null;
const isMacDesktop = /Mac/i.test(navigator.platform || navigator.userAgent);
const naiveTheme = computed(() => (ui.colorMode === "dark" ? darkTheme : null));
const themeOverrides = computed(() => naiveThemeOverrides(ui.themeId));
let unlistenFonts: (() => void) | undefined;

watchEffect(() => {
  applyDocumentTheme(ui.themeId);
  document.documentElement.dataset.editorFont = ui.fontFamily;
  const definition = themeDefinition(ui.themeId);
  const fontStack = ui.fontFamily === "system"
    ? definition.typography.bodyFont
    : editorFontStack(ui.fontFamily);
  const headingStack = ui.fontFamily === "system"
    ? definition.typography.headingFont
    : fontStack;
  document.documentElement.style.setProperty("--editor-font", fontStack);
  document.documentElement.style.setProperty("--atomic-editor-font", fontStack);
  document.documentElement.style.setProperty("--heading-font", headingStack);
  document.documentElement.style.setProperty("--atomic-editor-font-mono", definition.typography.monoFont);
  const fontSize = Number.isFinite(ui.fontSize) ? Math.min(32, Math.max(12, ui.fontSize)) : 17;
  const zoom = Number.isFinite(ui.documentZoom) ? Math.min(200, Math.max(50, ui.documentZoom)) : 100;
  document.documentElement.style.setProperty("--editor-body-size", `${fontSize}px`);
  document.documentElement.style.setProperty("--editor-zoom", String(zoom / 100));
  document.documentElement.style.setProperty("--atomic-editor-body-size", `calc(${fontSize}px * ${zoom / 100})`);
});

async function reloadImportedFonts(): Promise<void> {
  await refreshImportedFonts();
  if (!importedFontAvailable(ui.fontFamily)) {
    ui.fontFamily = "system";
    ui.statusText = "所选字体不可用，已切换为系统字体";
  }
}

onMounted(async () => {
  try {
    await reloadImportedFonts();
    unlistenFonts = await listenForImportedFontChanges(reloadImportedFonts);
  } catch (error) {
    console.error("Failed to initialize imported fonts", error);
    if (ui.fontFamily.startsWith("imported:")) ui.fontFamily = "system";
  }
});

onBeforeUnmount(() => unlistenFonts?.());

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
            <div
              v-if="ui.sidebarVisible"
              class="app-brand"
              data-tauri-drag-region
              @mousedown="handleTitlebarMouseDown"
              @dblclick="handleTitlebarDoubleClick"
            >Zphyr</div>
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

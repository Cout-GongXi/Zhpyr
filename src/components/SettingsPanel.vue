<script setup lang="ts">
import { computed, ref } from "vue";
import {
  NButton,
  NCard,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NMenu,
  NModal,
  NSelect,
  NSlider,
  NSwitch,
  type MenuOption,
  type SelectOption,
} from "naive-ui";
import {
  DARK_THEME_IDS,
  LIGHT_THEME_IDS,
  THEMES,
  type DarkThemeId,
  type LightThemeId,
} from "../theme";
import {
  SETTINGS_MIN_HEIGHT,
  SETTINGS_MIN_WIDTH,
  useUiStore,
  type StartupBehavior,
} from "../stores/ui";
import { chooseMarkdownDirectory } from "../editor/files/tauri-files";
import {
  chooseAndImportEditorFonts,
  deleteImportedEditorFont,
  editorFontOptions,
  importedEditorFonts,
} from "../editor/fonts";
import { confirmUi } from "../ui/feedback";

const ui = useUiStore();
const activeSection = ref<"file" | "appearance">("file");
const menuOptions: MenuOption[] = [
  { label: "文件", key: "file" },
  { label: "外观", key: "appearance" },
];
const startupOptions: SelectOption[] = [
  { label: "打开指定目录", value: "specific-directory" },
  { label: "打开新文件", value: "new-file" },
  { label: "打开上次目录和文件", value: "last-workspace-files" },
  { label: "打开上次使用的文件", value: "last-file" },
];
const editorModeOptions: SelectOption[] = [
  { label: "所见即所得", value: "wysiwyg" },
  { label: "源码", value: "source" },
];
const lightThemeOptions = LIGHT_THEME_IDS.map((id) => ({ label: THEMES[id].label, value: id }));
const darkThemeOptions = DARK_THEME_IDS.map((id) => ({ label: THEMES[id].label, value: id }));
const fontSuggestions = computed<SelectOption[]>(() => [
  ...editorFontOptions,
  ...importedEditorFonts.value.map((font) => ({
    label: `已导入 · ${font.displayName}`,
    value: `imported:${font.id}`,
  })),
]);

type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
let resize: {
  edge: ResizeEdge;
  pointerId: number;
  x: number;
  y: number;
  width: number;
  height: number;
} | null = null;

async function chooseStartupDirectory(): Promise<void> {
  const directory = await chooseMarkdownDirectory();
  if (directory) ui.startupDirectory = directory;
}

async function importFonts(): Promise<void> {
  try {
    const imported = await chooseAndImportEditorFonts();
    if (!imported.length) return;
    ui.fontFamily = `imported:${imported[0].id}`;
    ui.statusText = `已导入 ${imported.length} 个字体`;
  } catch (error) {
    console.error("Failed to import fonts", error);
    ui.statusText = `字体导入失败：${error instanceof Error ? error.message : "未知错误"}`;
  }
}

async function removeFont(fontId: string, displayName: string): Promise<void> {
  const confirmed = await confirmUi({
    title: "删除导入字体",
    content: `确定删除“${displayName}”吗？`,
    confirmText: "删除",
    danger: true,
  });
  if (!confirmed) return;
  if (ui.fontFamily === `imported:${fontId}`) ui.fontFamily = "system";
  try {
    await deleteImportedEditorFont(fontId);
    ui.statusText = "字体已删除";
  } catch (error) {
    console.error("Failed to delete imported font", error);
    ui.statusText = "字体删除失败";
  }
}

function startResize(event: PointerEvent, edge: ResizeEdge): void {
  if (event.button !== 0) return;
  resize = {
    edge,
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    width: ui.settingsWidth,
    height: ui.settingsHeight,
  };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  event.preventDefault();
}

function moveResize(event: PointerEvent): void {
  if (!resize || resize.pointerId !== event.pointerId) return;
  const horizontal = resize.edge.includes("e") ? event.clientX - resize.x
    : resize.edge.includes("w") ? resize.x - event.clientX : 0;
  const vertical = resize.edge.includes("s") ? event.clientY - resize.y
    : resize.edge.includes("n") ? resize.y - event.clientY : 0;
  const maxWidth = Math.max(SETTINGS_MIN_WIDTH, window.innerWidth - 32);
  const maxHeight = Math.max(SETTINGS_MIN_HEIGHT, window.innerHeight - 32);
  ui.setSettingsSize(
    Math.min(maxWidth, Math.max(SETTINGS_MIN_WIDTH, resize.width + horizontal)),
    Math.min(maxHeight, Math.max(SETTINGS_MIN_HEIGHT, resize.height + vertical)),
  );
}

function endResize(event: PointerEvent): void {
  if (!resize || resize.pointerId !== event.pointerId) return;
  const target = event.currentTarget as HTMLElement;
  if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
  resize = null;
  ui.setSettingsSize(ui.settingsWidth, ui.settingsHeight, true);
}
</script>

<template>
  <NModal :show="ui.settingsVisible" :mask-closable="true" @mask-click="ui.closeSettings" @esc="ui.closeSettings">
    <div
      class="settings-resizable"
      :style="{ width: `${ui.settingsWidth}px`, height: `${ui.settingsHeight}px` }"
      @pointermove="moveResize"
      @pointerup="endResize"
      @pointercancel="endResize"
    >
      <NCard
        class="settings-panel"
        content-class="settings-panel__content"
        title="偏好设置"
        :bordered="false"
        role="dialog"
        aria-modal="true"
      >
        <template #header-extra><NButton @click="ui.closeSettings">完成</NButton></template>
        <div class="settings-layout">
          <NMenu
            class="settings-navigation"
            :value="activeSection"
            :options="menuOptions"
            @update:value="activeSection = $event as 'file' | 'appearance'"
          />
          <div class="settings-content">
            <NForm v-if="activeSection === 'file'" label-placement="left" label-width="148" :show-feedback="false" class="settings-form">
              <h2>文件</h2>
              <h3>启动选项</h3>
              <NFormItem label="启动时">
                <NSelect
                  :value="ui.startupBehavior"
                  :options="startupOptions"
                  @update:value="ui.startupBehavior = $event as StartupBehavior"
                />
              </NFormItem>
              <NFormItem v-if="ui.startupBehavior === 'specific-directory'" label="指定目录">
                <div class="settings-directory-control">
                  <NInput :value="ui.startupDirectory ?? ''" readonly placeholder="尚未选择目录" />
                  <NButton @click="chooseStartupDirectory">选择</NButton>
                  <NButton v-if="ui.startupDirectory" @click="ui.startupDirectory = null">清除</NButton>
                </div>
              </NFormItem>
              <h3>保护与恢复</h3>
              <NFormItem label="切换文件时自动保存"><NSwitch v-model:value="ui.autoSaveOnTabSwitch" /></NFormItem>
              <NFormItem label="失去焦点时自动保存"><NSwitch v-model:value="ui.autoSaveOnWindowBlur" /></NFormItem>
            </NForm>

            <NForm v-else label-placement="left" label-width="148" :show-feedback="false" class="settings-form">
              <h2>外观</h2>
              <h3>侧边栏</h3>
              <NFormItem label="启动时显示侧边栏"><NSwitch v-model:value="ui.showSidebarOnStartup" /></NFormItem>
              <h3>字体</h3>
              <NFormItem label="编辑字体">
                <div class="settings-font-control">
                  <NSelect
                    class="settings-font-select"
                    v-model:value="ui.fontFamily"
                    filterable tag
                    :options="fontSuggestions"
                    placeholder="输入系统字体名称"
                  />
                  <NButton size="small" @click="importFonts">导入字体</NButton>
                </div>
              </NFormItem>
              <NFormItem v-if="importedEditorFonts.length" label="已导入字体">
                <div class="settings-imported-fonts">
                  <div v-for="font in importedEditorFonts" :key="font.id" class="settings-imported-font">
                    <span :title="font.originalFileName">{{ font.displayName }}</span>
                    <NButton size="tiny" @click="removeFont(font.id, font.displayName)">删除</NButton>
                  </div>
                </div>
              </NFormItem>
              <NFormItem label="字体大小">
                <NInputNumber class="settings-font-size" v-model:value="ui.fontSize" :min="12" :max="32" :step="1" />
              </NFormItem>
              <h3>缩放</h3>
              <NFormItem label="滚轮缩放"><NSwitch v-model:value="ui.enableModWheelZoom" /></NFormItem>
              <NFormItem label="文档缩放">
                <div class="settings-slider-control">
                  <NSlider v-model:value="ui.documentZoom" :min="50" :max="200" :step="10" />
                  <NInputNumber v-model:value="ui.documentZoom" :min="50" :max="200" :step="10" suffix="%" />
                </div>
              </NFormItem>
              <h3>主题</h3>
              <NFormItem label="浅色主题">
                <NSelect
                  :value="ui.lightThemeId"
                  :options="lightThemeOptions"
                  @update:value="ui.lightThemeId = $event as LightThemeId"
                />
              </NFormItem>
              <NFormItem label="深色主题">
                <NSelect
                  :value="ui.darkThemeId"
                  :options="darkThemeOptions"
                  @update:value="ui.darkThemeId = $event as DarkThemeId"
                />
              </NFormItem>
              <NFormItem label="默认编辑模式">
                <NSelect v-model:value="ui.editorMode" :options="editorModeOptions" />
              </NFormItem>
            </NForm>
          </div>
        </div>
      </NCard>
      <div
        v-for="edge in (['n','s','e','w','ne','nw','se','sw'] as ResizeEdge[])"
        :key="edge"
        class="settings-resize-handle"
        :class="`is-${edge}`"
        @pointerdown="startResize($event, edge)"
      />
    </div>
  </NModal>
</template>

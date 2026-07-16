<script setup lang="ts">
import { useUiStore } from "../stores/ui";
import { chooseMarkdownDirectory } from "../editor/files/tauri-files";

const ui = useUiStore();

async function chooseDefaultDirectory(): Promise<void> {
  const directory = await chooseMarkdownDirectory();
  if (directory) ui.defaultOpenDirectory = directory;
}
</script>

<template>
  <div class="settings-backdrop" role="presentation" @mousedown.self="ui.closeSettings">
    <section class="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <header class="settings-panel__header">
        <div>
          <p>偏好设置</p>
          <h2 id="settings-title">编辑器</h2>
        </div>
        <button type="button" class="settings-panel__done" @click="ui.closeSettings">完成</button>
      </header>
      <div class="settings-panel__group">
        <p class="settings-panel__group-title">外观与编辑</p>
        <label>
          <span>主题</span>
          <select v-model="ui.themeId">
            <option value="light">浅色</option>
            <option value="dark">深色</option>
          </select>
        </label>
        <label>
          <span>编辑字体</span>
          <select v-model="ui.fontFamily">
            <option value="system">系统衬线</option>
            <option value="sans">系统无衬线</option>
            <option value="mono">等宽字体</option>
          </select>
        </label>
        <label>
          <span>默认编辑模式</span>
          <select v-model="ui.editorMode">
            <option value="typora">所见即所得</option>
            <option value="source">源码</option>
          </select>
        </label>
      </div>
      <div class="settings-panel__group">
        <p class="settings-panel__group-title">启动与文件</p>
        <label>
          <span>退出后再次启动</span>
          <select
            :value="ui.restoreLastSession ? 'restore' : 'new'"
            @change="ui.setStartupBehavior(($event.target as HTMLSelectElement).value as 'restore' | 'new')"
          >
            <option value="restore">打开上次的文档</option>
            <option value="new">新建 Markdown 文档</option>
          </select>
        </label>
        <div class="settings-panel__directory">
          <div>
            <span>默认打开目录</span>
            <small :title="ui.defaultOpenDirectory ?? undefined">{{ ui.defaultOpenDirectory ?? '跟随系统默认位置' }}</small>
          </div>
          <div>
            <button type="button" @click="chooseDefaultDirectory">选择…</button>
            <button v-if="ui.defaultOpenDirectory" type="button" class="settings-panel__text-button" @click="ui.defaultOpenDirectory = null">清除</button>
          </div>
        </div>
        <label class="settings-panel__check">
          <input v-model="ui.sidebarVisible" type="checkbox" />
          <span>启动时显示侧栏</span>
        </label>
      </div>
    </section>
  </div>
</template>

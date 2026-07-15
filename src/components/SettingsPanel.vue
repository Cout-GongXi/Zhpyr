<script setup lang="ts">
import { useUiStore } from "../stores/ui";

const ui = useUiStore();
</script>

<template>
  <div class="settings-backdrop" role="presentation" @mousedown.self="ui.closeSettings">
    <section class="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <header>
        <h2 id="settings-title">设置</h2>
        <button type="button" @click="ui.closeSettings">完成</button>
      </header>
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
      <label class="settings-panel__check">
        <input v-model="ui.sidebarVisible" type="checkbox" />
        <span>启动时显示侧栏</span>
      </label>
      <label class="settings-panel__check">
        <input v-model="ui.restoreLastSession" type="checkbox" />
        <span>恢复上次会话</span>
      </label>
    </section>
  </div>
</template>

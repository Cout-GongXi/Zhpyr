<script setup lang="ts">
import type { DocumentTab } from "../session/models";

defineProps<{
  tabs: readonly DocumentTab[];
  activeTabId: string | null;
}>();

const emit = defineEmits<{
  select: [tabId: string];
  close: [tabId: string];
  tabMenu: [event: MouseEvent, tab: DocumentTab];
}>();
</script>

<template>
  <nav class="document-tabbar" aria-label="打开的文档">
    <div class="document-tabbar__tabs" role="tablist">
      <div
        v-for="tab in tabs"
        :key="tab.id"
        role="tab"
        tabindex="0"
        class="document-tab"
        :class="{ 'is-active': tab.id === activeTabId, 'has-conflict': tab.externalConflict }"
        :aria-selected="tab.id === activeTabId"
        :title="tab.path ?? tab.title"
        @click="emit('select', tab.id)"
        @auxclick.middle.prevent="emit('close', tab.id)"
        @keydown.enter.prevent="emit('select', tab.id)"
        @keydown.space.prevent="emit('select', tab.id)"
        @contextmenu.prevent.stop="emit('tabMenu', $event, tab)"
      >
        <span class="document-tab__state" aria-hidden="true">
          {{ tab.loading !== "idle" ? "◌" : tab.externalConflict ? "!" : tab.dirty ? "●" : "" }}
        </span>
        <span class="document-tab__title">{{ tab.title }}</span>
        <button
          type="button"
          class="document-tab__close"
          :aria-label="`关闭 ${tab.title}`"
          @click.stop="emit('close', tab.id)"
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
    </div>
  </nav>
</template>

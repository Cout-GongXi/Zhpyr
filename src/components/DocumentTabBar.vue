<script setup lang="ts">
import { Plus, X } from "lucide";
import type { DocumentTab } from "../session/models";

defineProps<{
  tabs: readonly DocumentTab[];
  activeTabId: string | null;
}>();

const emit = defineEmits<{
  select: [tabId: string];
  close: [tabId: string];
  create: [];
}>();
</script>

<template>
  <nav class="document-tabbar" aria-label="打开的文档">
    <div class="document-tabbar__tabs" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="document-tab"
        :class="{ 'is-active': tab.id === activeTabId, 'has-conflict': tab.externalConflict }"
        :aria-selected="tab.id === activeTabId"
        :title="tab.path ?? tab.title"
        @click="emit('select', tab.id)"
        @auxclick.middle.prevent="emit('close', tab.id)"
      >
        <span class="document-tab__state" aria-hidden="true">
          {{ tab.loading !== "idle" ? "◌" : tab.externalConflict ? "!" : tab.dirty ? "●" : "" }}
        </span>
        <span class="document-tab__title">{{ tab.title }}</span>
        <span
          class="document-tab__close"
          role="button"
          tabindex="0"
          :aria-label="`关闭 ${tab.title}`"
          @click.stop="emit('close', tab.id)"
          @keydown.enter.stop.prevent="emit('close', tab.id)"
          @keydown.space.stop.prevent="emit('close', tab.id)"
        >
          <X :size="12" aria-hidden="true" />
        </span>
      </button>
    </div>
    <button type="button" class="document-tabbar__new" title="新建文档" aria-label="新建文档" @click="emit('create')">
      <Plus :size="14" aria-hidden="true" />
    </button>
  </nav>
</template>

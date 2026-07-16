<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from "vue";
import { NButton, NCard, NInput, NModal, useMessage } from "naive-ui";
import {
  installUiFeedbackConsumer,
  type UiFeedbackRequest,
} from "../ui/feedback";

const active = ref<Exclude<UiFeedbackRequest, { kind: "message" }> | null>(null);
const queue: Array<Exclude<UiFeedbackRequest, { kind: "message" }>> = [];
const inputValue = ref("");
const input = useTemplateRef<InstanceType<typeof NInput>>("input");
const message = useMessage();
let uninstall: (() => void) | undefined;

function showNext(): void {
  if (active.value || queue.length === 0) return;
  active.value = queue.shift() ?? null;
  inputValue.value = active.value?.kind === "prompt" ? active.value.value ?? "" : "";
  if (active.value?.kind === "prompt") void nextTick(() => input.value?.focus());
}

function settle(value: string | boolean | null): void {
  const request = active.value;
  active.value = null;
  if (!request) return;
  if (request.kind === "confirm") request.resolve(Boolean(value));
  else if (request.kind === "prompt") request.resolve(typeof value === "string" ? value.trim() || null : null);
  else request.resolve(typeof value === "string" ? value : null);
  void nextTick(showNext);
}

function receive(request: UiFeedbackRequest): void {
  if (request.kind === "message") {
    message[request.type](request.content);
    return;
  }
  queue.push(request);
  showNext();
}

onMounted(() => {
  uninstall = installUiFeedbackConsumer(receive);
});

onBeforeUnmount(() => {
  uninstall?.();
  active.value?.resolve(active.value.kind === "confirm" ? false : null);
  for (const request of queue) request.resolve(request.kind === "confirm" ? false : null);
});
</script>

<template>
  <NModal
    :show="Boolean(active)"
    :mask-closable="false"
    :close-on-esc="true"
    @esc="settle(null)"
    @mask-click="settle(null)"
  >
    <NCard class="ui-feedback-card" :title="active?.title" role="dialog" aria-modal="true">
      <p class="ui-feedback-card__content">{{ active?.content }}</p>
      <label v-if="active?.kind === 'prompt'" class="ui-feedback-card__field">
        <span>{{ active.label ?? "输入" }}</span>
        <NInput
          ref="input"
          v-model:value="inputValue"
          :placeholder="active.placeholder"
          @keydown.enter.prevent="settle(inputValue)"
        />
      </label>
      <div class="ui-feedback-card__actions">
        <template v-if="active?.kind === 'choice'">
          <NButton
            v-for="option in active.options"
            :key="option.value"
            :type="option.type"
            @click="settle(option.value)"
          >{{ option.label }}</NButton>
        </template>
        <template v-else-if="active">
          <NButton @click="settle(null)">{{ active.cancelText ?? "取消" }}</NButton>
          <NButton
            :type="active.danger ? 'error' : 'primary'"
            @click="settle(active.kind === 'prompt' ? inputValue : true)"
          >{{ active.confirmText ?? "确定" }}</NButton>
        </template>
      </div>
    </NCard>
  </NModal>
</template>

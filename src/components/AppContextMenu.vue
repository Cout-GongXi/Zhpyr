<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { NDropdown, type DropdownOption } from "naive-ui";
import { appCommands } from "../commands/registry";

const show = ref(false);
const x = ref(0);
const y = ref(0);
const target = ref<HTMLElement | null>(null);
const options = ref<DropdownOption[]>([]);

const editOptions: DropdownOption[] = [
  { label: "撤销", key: "undo" },
  { label: "重做", key: "redo" },
  { type: "divider", key: "d0" },
  { label: "剪切", key: "cut" },
  { label: "复制", key: "copy" },
  { label: "粘贴", key: "paste" },
  { label: "全选", key: "select-all" },
];

function handleContextMenu(event: MouseEvent): void {
  if (event.defaultPrevented) return;
  event.preventDefault();
  target.value = event.target instanceof HTMLElement ? event.target : null;
  const inEditor = Boolean(target.value?.closest(".cm-editor"));
  options.value = inEditor
    ? [...editOptions, { type: "divider", key: "d1" }, { label: "插入图片…", key: "insert-image" }]
    : editOptions;
  x.value = event.clientX;
  y.value = event.clientY;
  show.value = true;
}

function select(key: string | number): void {
  show.value = false;
  const value = String(key);
  if (value === "undo") void appCommands.execute("edit.undo");
  else if (value === "redo") void appCommands.execute("edit.redo");
  else if (value === "insert-image") void appCommands.execute("edit.insertImage");
  else if (value === "select-all") {
    target.value?.focus();
    document.execCommand("selectAll");
  } else if (["cut", "copy", "paste"].includes(value)) {
    target.value?.focus();
    document.execCommand(value);
  }
}

onMounted(() => document.addEventListener("contextmenu", handleContextMenu));
onBeforeUnmount(() => document.removeEventListener("contextmenu", handleContextMenu));
</script>

<template>
  <NDropdown
    trigger="manual"
    placement="bottom-start"
    :show="show"
    :x="x"
    :y="y"
    :options="options"
    @select="select"
    @clickoutside="show = false"
  />
</template>

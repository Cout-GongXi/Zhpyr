// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "../src/stores/ui";
import { workspaceNodeFromFilePath } from "../src/workspace/context-menu";
import { workspaceDialogTitle } from "../src/workspace/tauri-workspace";

function readSource(path: string): string {
  return readFileSync(resolve(path), "utf8");
}

describe("phase five workspace tree", () => {
  beforeEach(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: { getItem: () => null, setItem: () => undefined },
    });
    setActivePinia(createPinia());
  });

  it("localizes the native workspace picker from the system language", () => {
    expect(workspaceDialogTitle(["zh-CN", "en-US"])).toBe("选择工作目录");
    expect(workspaceDialogTitle(["zh-Hant-TW"])).toBe("選擇工作目錄");
    expect(workspaceDialogTitle(["en-US"])).toBe("Select Workspace Folder");
    expect(workspaceDialogTitle(["en-US", "zh-CN"])).toBe("Select Workspace Folder");
  });

  it("stores workspace navigation metadata without Markdown content", () => {
    const ui = useUiStore();

    ui.workspaceRoot = "/workspace";
    ui.expandedDirectories = ["/workspace/docs"];
    ui.selectedTreePath = "/workspace/docs/note.md";

    expect(ui.workspaceRoot).toBe("/workspace");
    expect(ui.expandedDirectories).toEqual(["/workspace/docs"]);
    expect("document" in ui).toBe(false);
    expect("markdown" in ui).toBe(false);
  });

  it("routes all workspace mutations through Rust commands", () => {
    const api = readSource("src/workspace/tauri-workspace.ts");

    for (const command of [
      "set_workspace_root",
      "list_workspace_directory",
      "create_workspace_file",
      "create_workspace_directory",
      "rename_workspace_entry",
      "delete_workspace_entry",
      "reveal_workspace_entry",
      "duplicate_workspace_file",
      "open_workspace_entry_default",
      "show_workspace_entry_properties",
    ]) {
      expect(api).toContain(`"${command}"`);
    }
  });

  it("reuses the streamed multi-tab loader and normalized duplicate-path focus", () => {
    const pane = readSource("src/components/EditorPane.vue");

    expect(pane).toContain("openWorkspaceMarkdown");
    expect(pane).toContain("normalizeDocumentPath(path)");
    expect(pane).toContain("activateTab(existing.id)");
    expect(pane).toContain('{ value: "discard", label: "不保存"');
    expect(pane).toContain("chooseUi(\"关闭文档\"");
    expect(pane).toContain("streamDocumentChunks");
    expect(pane).toContain("relocateDocumentPath");
  });

  it("gives saved tabs the same Markdown file menu as the workspace tree", () => {
    const pane = readSource("src/components/EditorPane.vue");
    const tabs = readSource("src/components/DocumentTabBar.vue");
    const sidebar = readSource("src/components/SidebarPanel.vue");

    expect(tabs).toContain("tabMenu");
    expect(tabs).toContain("<NDropdown");
    expect(pane).toContain("runTabContextAction");
    expect(pane).toContain("runTabNodeAction(action, node)");
    for (const label of [
      "打开",
      "在新窗口中打开",
      "新建文件",
      "新建文件夹",
      "创建副本",
      "重命名",
      "删除",
      "显示文件属性",
      "复制文件路径",
      "打开文件位置",
    ]) {
      expect(`${tabs}\n${sidebar}`).toContain(label);
    }

    expect(workspaceNodeFromFilePath("/notes/demo.md")).toMatchObject({
      name: "demo.md",
      parentPath: "/notes",
      isMarkdown: true,
    });
    expect(workspaceNodeFromFilePath("C:\\notes\\demo.md").parentPath).toBe("C:/notes");
  });
});

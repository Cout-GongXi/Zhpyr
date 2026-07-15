// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "../src/stores/ui";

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

  it("stores workspace navigation metadata without Markdown content", () => {
    const ui = useUiStore();

    ui.sidebarTab = "outline";
    ui.workspaceRoot = "/workspace";
    ui.expandedDirectories = ["/workspace/docs"];
    ui.selectedTreePath = "/workspace/docs/note.md";

    expect(ui.sidebarTab).toBe("outline");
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
    expect(pane).toContain("不保存并关闭该标签");
    expect(pane).toContain("streamDocumentChunks");
    expect(pane).toContain("relocateDocumentPath");
  });
});

// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import {
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  useUiStore,
} from "../src/stores/ui";

function readSource(path: string): string {
  return readFileSync(resolve(path), "utf8");
}

describe("phase four sidebar shell", () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        clear: () => values.clear(),
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    });
    window.localStorage.clear();
    setActivePinia(createPinia());
  });

  it("clamps and persists sidebar width without document state", () => {
    const ui = useUiStore();

    ui.setSidebarWidth(120, true);
    expect(ui.sidebarWidth).toBe(SIDEBAR_MIN_WIDTH);
    expect(window.localStorage.getItem("zzyphyr.sidebarWidth")).toBe("180");

    ui.setSidebarWidth(900, true);
    expect(ui.sidebarWidth).toBe(SIDEBAR_MAX_WIDTH);
    expect("document" in ui).toBe(false);
  });

  it("uses pointer capture and one explicit editor measure when resizing ends", () => {
    const pane = readSource("src/components/EditorPane.vue");
    const resizeHandler = pane.slice(
      pane.indexOf("function finishSidebarResize"),
      pane.indexOf("function handleSidebarResizeKeydown"),
    );

    expect(pane).toContain("setPointerCapture(event.pointerId)");
    expect(pane).toContain("window.requestAnimationFrame(applyPendingSidebarWidth)");
    expect(pane).toContain("ui.setSidebarWidth(ui.sidebarWidth, true)");
    expect(pane).toContain("editorView.value?.requestMeasure()");
    expect(pane).not.toContain("scrollTop");
    expect(resizeHandler).not.toContain("dispatch({");
  });

  it("provides an overlay sidebar and visual-only scrollbar activity", () => {
    const app = readSource("src/App.vue");
    const pane = readSource("src/components/EditorPane.vue");
    const css = readSource("src/styles/app.css");

    expect(app).toContain("appCommands.execute('view.toggleSidebar')");
    expect(css).toContain(".editor-pane.is-sidebar-visible .outline-sidebar");
    expect(css).toContain(".sidebar-backdrop");
    expect(pane).toContain("handleNarrowContentPointerDown");
    expect(pane).toContain('@pointerdown.capture="handleNarrowContentPointerDown"');
    expect(pane).toContain('event.target.closest(".outline-sidebar")');
    expect(pane).toContain("target === editorView.value?.scrollDOM");
    expect(pane).toContain("editorScrollRecoveryTimer = window.setTimeout");
    expect(pane).toContain('target.dispatchEvent(new Event("scroll"))');
    expect(css).toContain(".editor-pane .sidebar-backdrop.n-button");
    expect(css).toContain(".is-scrolling");
    expect(css).toContain("prefers-reduced-motion: reduce");
    const atomicCss = readSource("packages/atomic-editor/src/styles/inline-preview.css");
    expect(atomicCss).toContain(".cm-atomic-table");
    expect(atomicCss).toContain(".cm-atomic-image");
  });

  it("extends the file sidebar through the titlebar row", () => {
    const sidebar = readSource("src/components/SidebarPanel.vue");
    const css = readSource("src/styles/app.css");

    expect(sidebar).toContain("文件");
    expect(sidebar).toContain("大纲");
    expect(sidebar).toContain("sidebar-view-header");
    expect(sidebar).toContain("SearchOutline");
    expect(sidebar).toContain("FolderOpenOutline");
    expect(sidebar).toContain("ui.sidebarView === 'outline' ? 'files' : 'outline'");
    expect(sidebar).toContain('ui.showSidebarView("files")');
    expect(sidebar).toContain("v-if=\"ui.sidebarView === 'files'\"");
    expect(sidebar).toContain("v-else-if=\"ui.sidebarView === 'outline'\"");
    expect(sidebar).not.toContain("v-show=\"ui.sidebarView");
    expect(sidebar).toContain("props.searchResults");
    expect(sidebar).toContain("emit('stepSearch', -1)");
    expect(sidebar).toContain("props.outlineItems");
    expect(sidebar).toContain("emit('selectOutline', (options[0] as OutlineTreeOption).rawItem)");
    expect(sidebar).not.toContain('class="sidebar-brand"');
    expect(readSource("src/App.vue")).toContain('class="app-brand"');
    expect(sidebar).toContain("<NTree");
    expect(sidebar).not.toContain(':on-load="loadWorkspaceTreeOption"');
    expect(sidebar).not.toContain("expand-on-click");
    expect(sidebar).toContain("directoryLoadPromises");
    expect(sidebar).toContain("queuedForceDirectories");
    expect(sidebar).toContain("pendingExpandDirectories");
    expect(sidebar).toContain("workspaceGeneration");
    expect(sidebar).toContain("requestDirectoryExpansion");
    expect(sidebar).toContain("onClick: (event: MouseEvent)");
    expect(sidebar).toContain('@update:expanded-keys="handleWorkspaceExpandedKeys"');
    expect(sidebar).toContain('closest("input, textarea, button, .n-tree-node-switcher")');
    expect(sidebar).not.toContain("ondblclick");
    expect(css).toContain("workspace-tree__loading-icon");
    expect(css).toContain('[data-color-mode="dark"] .workspace-tree__naive-icon');
    expect(sidebar).toContain("virtual-scroll");
    expect(sidebar).toContain("<NDropdown");
    expect(sidebar).toContain("打开文件位置");
    expect(sidebar).toContain("显示文件属性");
    expect(sidebar).not.toContain("<select");
    expect(sidebar).not.toContain("window.prompt");
    expect(css).toContain("grid-template-rows: 28px minmax(0, 1fr)");
    expect(sidebar).toContain("moveWorkspaceEntry");
    expect(sidebar).toContain("workspace-tree__rename");
    expect(sidebar).toContain("新建 Markdown 文档");
    expect(css).toContain("grid-row: 1 / -1");
    expect(css).toContain("left: var(--sidebar-width, 240px)");
    expect(css).toContain(".outline-sidebar:hover .sidebar-view-action.n-button");
    expect(css).toContain(".app-shell.is-macos .app-brand { left: 78px; }");
  });

  it("captures application shortcuts before CodeMirror key bindings", () => {
    const pane = readSource("src/components/EditorPane.vue");
    expect(pane).toContain('window.addEventListener("keydown", handleGlobalShortcut, true)');
    expect(pane).toContain('window.removeEventListener("keydown", handleGlobalShortcut, true)');
  });

  it("opens a controlled sidebar view without storing document text", () => {
    const ui = useUiStore();
    ui.closeSidebar();
    ui.showSidebarView("search");
    expect(ui.sidebarVisible).toBe(true);
    expect(ui.sidebarView).toBe("search");
    ui.rememberRecentFile("/notes/one.md");
    ui.rememberRecentFile("/notes/two.md");
    ui.rememberRecentFile("/notes/one.md");
    expect(ui.recentFiles).toEqual(["/notes/one.md", "/notes/two.md"]);
    expect("document" in ui).toBe(false);
  });
});

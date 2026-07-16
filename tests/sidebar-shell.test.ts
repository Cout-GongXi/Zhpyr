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
    expect(pane).toContain("view.requestMeasure()");
    expect(pane).not.toContain("scrollTop");
    expect(resizeHandler).not.toContain("dispatch({");
  });

  it("provides an overlay sidebar and visual-only scrollbar activity", () => {
    const app = readSource("src/App.vue");
    const css = readSource("src/styles/app.css");

    expect(app).toContain("appCommands.execute('view.toggleSidebar')");
    expect(css).toContain(".editor-pane.is-sidebar-visible .outline-sidebar");
    expect(css).toContain(".sidebar-backdrop");
    expect(css).toContain(".is-scrolling");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain(".cm-md-table-widget");
    expect(css).toContain(".cm-md-mermaid-widget");
    expect(css).toContain(".cm-md-math-widget-block");
  });

  it("extends the outline sidebar through the titlebar row", () => {
    const sidebar = readSource("src/components/SidebarPanel.vue");
    const contextMenu = readSource("src/workspace/context-menu.ts");
    const css = readSource("src/styles/app.css");

    expect(sidebar).toContain('role="tablist"');
    expect(sidebar).toContain("文件");
    expect(sidebar).toContain("大纲");
    expect(sidebar).toContain('<div class="sidebar-brand">Zphyr</div>');
    expect(sidebar).toContain("showWorkspaceNodeMenu");
    expect(contextMenu).toContain("打开文件位置");
    expect(contextMenu).toContain("显示文件属性");
    expect(sidebar).not.toContain("<select");
    expect(sidebar).not.toContain("window.prompt");
    expect(css).toContain("grid-template-rows: 42px minmax(0, 1fr)");
    expect(css).toContain("grid-row: 1 / -1");
    expect(css).toContain("left: var(--sidebar-width, 240px)");
  });
});

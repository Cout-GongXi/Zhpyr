import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it } from "vitest";
import { useUiStore } from "../src/stores/ui";

function readSource(path: string): string {
  return readFileSync(resolve(path), "utf8");
}

describe("phase three application shell", () => {
  it("toggles the semantic theme id without introducing document state", () => {
    setActivePinia(createPinia());
    const ui = useUiStore();

    ui.toggleTheme();
    expect(ui.themeId).toBe("dark");
    ui.toggleTheme();
    expect(ui.themeId).toBe("light");
    expect("document" in ui).toBe(false);
  });

  it("exposes an accessible icon-only theme control in the titlebar", () => {
    const app = readSource("src/App.vue");

    expect(app).toContain('class="titlebar__icon-button"');
    expect(app).toContain("appCommands.execute('view.toggleTheme')");
    expect(app).toContain(":aria-label=");
  });

  it("keeps sidebar, editor mode and theme controls in the titlebar", () => {
    const app = readSource("src/App.vue");

    expect(app).toContain("appCommands.execute('view.toggleSidebar')");
    expect(app).toContain("appCommands.execute('view.toggleSourceMode')");
    expect(app).toContain("appCommands.execute('view.toggleTheme')");
    expect(app).toContain("<DocumentTabBar");
    expect(app).not.toContain("editorPane?.openFile()");
    expect(app).not.toContain("editorPane?.saveFile()");
    expect(app).not.toContain("editorPane?.reloadFile()");
  });

  it("keeps the sidebar full-height and status metadata inside the editor surface", () => {
    const pane = readSource("src/components/EditorPane.vue");
    const css = readSource("src/styles/app.css");
    const editorPaneRule = css.match(/\.editor-pane\s*\{([^}]*)\}/s)?.[1] ?? "";
    const statusRule = css.match(/\.statusbar\s*\{([^}]*)\}/s)?.[1] ?? "";

    expect(pane).toContain('class="editor-surface"');
    expect(pane.indexOf('class="statusbar"')).toBeGreaterThan(
      pane.indexOf('class="editor-surface"'),
    );
    expect(editorPaneRule).toContain("grid-template-rows: 42px minmax(0, 1fr)");
    expect(pane).toContain("ui.activeCharacterCount.toLocaleString()");
    expect(pane).not.toContain("<span>Markdown</span>");
    expect(pane).not.toContain("ui.activeEncoding");
    expect(statusRule).toContain("position: absolute");
    expect(statusRule).toContain("pointer-events: none");
    expect(statusRule).not.toContain("border-top");
    expect(statusRule).not.toContain("background:");
  });

  it("integrates document tabs into the single top titlebar", () => {
    const app = readSource("src/App.vue");
    const tabs = readSource("src/components/DocumentTabBar.vue");
    const css = readSource("src/styles/app.css");
    const headerStart = app.indexOf('<header');
    const headerEnd = app.indexOf('</header>');
    const tabbar = app.indexOf('<DocumentTabBar');

    expect(tabbar).toBeGreaterThan(headerStart);
    expect(tabbar).toBeLessThan(headerEnd);
    expect(app).toContain("titlebar__sidebar-toggle");
    expect(app).toContain("titlebar__new-document");
    expect(app).toContain("@tab-menu=\"editorPane?.showTabContextMenu\"");
    expect(tabs).toContain("@contextmenu.prevent.stop");
    expect(tabs).not.toContain("document-tabbar__new");
    const closeRule = css.match(/\.document-tab__close\s*\{([^}]*)\}/s)?.[1] ?? "";
    expect(closeRule).toContain("background: transparent");
  });
});

import { readFileSync, readdirSync } from "node:fs";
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
    expect(ui.colorMode).toBe("dark");
    expect(ui.themeId).toBe("catppuccin-macchiato");
    ui.toggleTheme();
    expect(ui.colorMode).toBe("light");
    expect(ui.themeId).toBe("paper");
    expect("document" in ui).toBe(false);
  });

  it("exposes an accessible icon-only theme control in the titlebar", () => {
    const app = readSource("src/App.vue");

    expect(app).toContain("<NButton");
    expect(app).toContain('class="titlebar-action"');
    expect(app).not.toContain("quaternary circle");
    expect(app).toContain("<NTooltip");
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
    expect(editorPaneRule).toContain("grid-template-rows: 28px minmax(0, 1fr)");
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
    const settings = readSource("src/components/SettingsPanel.vue");
    const css = readSource("src/styles/app.css");
    const headerStart = app.indexOf('<header');
    const headerEnd = app.indexOf('</header>');
    const tabbar = app.indexOf('<DocumentTabBar');

    expect(tabbar).toBeGreaterThan(headerStart);
    expect(tabbar).toBeLessThan(headerEnd);
    expect(app).toContain("<NConfigProvider");
    expect(app).toContain('class="app-provider"');
    expect(app).toContain("<NDialogProvider>");
    expect(app).toContain("<NMessageProvider");
    expect(app).toContain("@tab-menu-action=\"editorPane?.runTabContextAction\"");
    expect(tabs).toContain("@contextmenu");
    expect(tabs).toContain("关闭右侧标签");
    expect(tabs).toContain("关闭所有标签");
    expect(tabs).toContain("<NDropdown");
    expect(tabs).toContain("<NTabs");
    expect(tabs).toContain(':tabs-padding="0"');
    expect(tabs).toContain(":tab-props=");
    expect(tabs).toContain("new ResizeObserver(measureTabWidth)");
    expect(tabs).toContain("TAB_MIN_WIDTH = 88");
    expect(tabs).toContain("TAB_MAX_WIDTH = 172");
    expect(tabs).not.toContain("document-tabbar__new");
    expect(css).toContain(".document-tabbar .n-tabs");
    expect(app).toContain("'is-macos': isMacDesktop");
    expect(css).toContain("height: 28px");
    expect(css).toContain("border-radius: 6px");
    expect(css).toContain(".titlebar__actions .titlebar-action.n-button:hover");
    const titlebarActionRule = css.match(/\.titlebar__actions \.titlebar-action\.n-button\s*\{([^}]*)\}/s)?.[1] ?? "";
    expect(titlebarActionRule).toContain("background: transparent");
    expect(css).not.toContain('.titlebar-action.n-button[aria-pressed="true"]');
    expect(css).toContain(".titlebar__actions .titlebar-action.n-button:focus-visible");
    expect(css).toContain(".app-shell.is-macos:not(.is-sidebar-visible) .titlebar");
    const tabWrapperRule = css.match(/\.document-tabbar \.n-tabs-tab-wrapper\s*\{([^}]*)\}/s)?.[1] ?? "";
    const tabLabelRule = css.match(/\.document-tabbar \.n-tabs-tab__label\s*\{([^}]*)\}/s)?.[1] ?? "";
    expect(tabWrapperRule).toContain("min-width: var(--document-tab-width, 172px)");
    expect(tabWrapperRule).toContain("max-width: var(--document-tab-width, 172px)");
    expect(tabWrapperRule).toContain("flex: 0 0 var(--document-tab-width, 172px)");
    expect(tabLabelRule).toContain("overflow: hidden");
    expect(css).toContain("text-overflow: ellipsis");
    const providerRule = css.match(/\.app-provider\s*\{([^}]*)\}/s)?.[1] ?? "";
    const shellRule = css.match(/\.app-shell\s*\{([^}]*)\}/s)?.[1] ?? "";
    expect(providerRule).toContain("height: 100%");
    expect(providerRule).toContain("overflow: hidden");
    expect(shellRule).toContain("height: 100%");
    expect(shellRule).toContain("overflow: hidden");
    expect(settings).toContain('content-class="settings-panel__content"');
    expect(css).toContain(".settings-panel__content");
    expect(css).not.toContain(".app-input-dialog");
  });

  it("uses Naive UI for Vue interaction controls", () => {
    const vueSources = readdirSync(resolve("src/components"))
      .filter((name) => name.endsWith(".vue"))
      .map((name) => readSource(`src/components/${name}`))
      .concat(readSource("src/App.vue"));
    const templates = vueSources.map((source) => source.split("<template>")[1] ?? "").join("\n");

    expect(templates).not.toMatch(/<(button|input|select|textarea|form)(?:\s|>)/i);
    expect(vueSources.join("\n")).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
  });

  it("supports compact system and imported editor font controls", () => {
    const settings = readSource("src/components/SettingsPanel.vue");
    const fonts = readSource("src/editor/fonts.ts");
    const css = readSource("src/styles/app.css");

    expect(settings).toContain("chooseAndImportEditorFonts");
    expect(settings).toContain("deleteImportedEditorFont");
    expect(settings).toContain("导入字体");
    expect(settings).toContain('label-placement="left"');
    expect(settings).toContain('label-width="148"');
    expect(settings).not.toContain("quaternary");
    expect(fonts).toContain('{ label: "系统默认", value: "system" }');
    expect(fonts).toContain("new FontFace");
    expect(fonts).toContain("imported:");
    expect(css.match(/\.settings-font-select\s*\{([^}]*)\}/s)?.[1]).toContain("width: 240px");
    expect(css.match(/\.settings-font-size\s*\{([^}]*)\}/s)?.[1]).toContain("width: 120px");
    expect(css).toContain(".settings-form .n-form-item-label");
    expect(css).toContain("justify-content: flex-start");
  });

  it("recovers stale editor viewports without measuring every scroll frame", () => {
    const pane = readSource("src/components/EditorPane.vue");

    expect(pane).toContain("editorScrollRecoveryTimer = window.setTimeout");
    expect(pane).toContain("document.elementFromPoint");
    expect(pane).toContain("view.viewport.to < view.state.doc.length");
    expect(pane).toContain('target.dispatchEvent(new Event("scroll"))');
    expect(pane).toContain("event.isTrusted");
    expect(pane).not.toContain("editorScrollMeasureFrame");
  });

  it("keeps optional code grammars outside the initial CodeMirror chunk", () => {
    const viteConfig = readSource("vite.config.ts");

    expect(viteConfig).toContain("codemirrorCorePackages");
    expect(viteConfig).toContain('"@codemirror/lang-markdown"');
    expect(viteConfig).not.toContain('id.includes("/node_modules/@codemirror/")');
    expect(viteConfig).not.toContain('id.includes("/node_modules/@lezer/")');
  });
});

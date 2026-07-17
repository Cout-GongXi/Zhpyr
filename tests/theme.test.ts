// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { undo } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEditor, setEditorTheme } from "../src/editor/core/create-editor";
import { editorThemeIdFacet } from "../src/editor/theme";
import { useUiStore } from "../src/stores/ui";
import {
  DARK_THEME_IDS,
  LIGHT_THEME_IDS,
  THEMES,
  applyDocumentTheme,
  isThemeId,
  naiveThemeOverrides,
  themeDefinition,
} from "../src/theme";

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.replaceChildren();
  applyDocumentTheme("paper");
});

function createThemeView(source: string, onDocumentChange = vi.fn()): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  view = createEditor({ parent, document: source, themeId: "paper", onDocumentChange });
  return view;
}

function relativeLuminance(color: string): number {
  const channels = color.slice(1, 7).match(/../g)?.map((part) => Number.parseInt(part, 16) / 255) ?? [];
  const [red = 0, green = 0, blue = 0] = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(foreground: string, background: string): number {
  const light = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const dark = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (light + 0.05) / (dark + 0.05);
}

describe("semantic theme system", () => {
  it("keeps separate light/dark selections and only UI metadata in Pinia", () => {
    setActivePinia(createPinia());
    const ui = useUiStore();
    expect(ui.themeId).toBe("paper");
    ui.lightThemeId = "editorial";
    ui.darkThemeId = "midnight-ink";
    ui.colorMode = "dark";
    expect(ui.themeId).toBe("midnight-ink");
    expect(isThemeId(ui.themeId)).toBe(true);
    expect(LIGHT_THEME_IDS).toHaveLength(3);
    expect(DARK_THEME_IDS).toHaveLength(3);
    expect("themeVariables" in ui).toBe(false);
  });

  it("switches the Atomic editor theme without changing Markdown or history", () => {
    const onDocumentChange = vi.fn();
    const source = "# Heading\n\n**body**";
    const editor = createThemeView(source, onDocumentChange);
    editor.dispatch({
      selection: EditorSelection.cursor(source.length),
      changes: { from: source.length, insert: "!" },
      userEvent: "input.type",
    });
    const selection = editor.state.selection.toJSON();
    onDocumentChange.mockClear();

    applyDocumentTheme("midnight-ink");
    setEditorTheme(editor, "midnight-ink");

    expect(editor.state.facet(editorThemeIdFacet)).toBe("midnight-ink");
    expect(editor.state.doc.toString()).toBe(source + "!");
    expect(editor.state.selection.toJSON()).toEqual(selection);
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(undo(editor)).toBe(true);
    expect(editor.state.doc.toString()).toBe(source);
  });

  it("keeps concrete colors in semantic tokens, not the Atomic fork CSS", () => {
    const appCss = readFileSync(resolve("src/styles/app.css"), "utf8");
    const atomicCss = readFileSync(
      resolve("packages/atomic-editor/src/styles/inline-preview.css"),
      "utf8",
    );
    for (const token of [
      "--editor-bg",
      "--surface-bg",
      "--text-primary",
      "--text-muted",
      "--selection-bg",
      "--accent-color",
    ]) {
      expect(appCss).toContain(token);
    }
    expect(appCss).toContain(':root[data-color-mode="dark"]');
    expect(atomicCss).toContain(".cm-atomic-h1");
    expect(atomicCss).not.toContain("--atomic-editor-code-rail");
    expect(atomicCss).toContain(".cm-atomic-code-closing-before-blank");
    expect(atomicCss).toContain(".cm-atomic-code-first-content");
    expect(atomicCss).toContain(".cm-atomic-code-last-content");
    expect(atomicCss).toContain(".cm-line.cm-atomic-code-opening-line > .cm-widgetBuffer");
    expect(atomicCss).toContain("background: var(--atomic-editor-bg");
    expect(atomicCss).not.toContain('[data-color-mode="light"] .atomic-cm-editor');
    expect(atomicCss).not.toContain("--atomic-editor-code-bg: #f3f1fb");
    expect(atomicCss).toContain("justify-content: center");
    expect(naiveThemeOverrides("paper")).toHaveProperty("Button");
    expect(naiveThemeOverrides("midnight-ink")).toHaveProperty("Dropdown");
  });

  it("publishes each theme's syntax and body-popover colors to Atomic", () => {
    applyDocumentTheme("paper");
    const root = document.documentElement.style;
    expect(root.getPropertyValue("--atomic-editor-bg-panel")).toBe("#f2ede3");
    expect(root.getPropertyValue("--atomic-editor-fg")).toBe("#3b352d");
    expect(root.getPropertyValue("--atomic-editor-hl-keyword")).toBe("#754a82");

    applyDocumentTheme("midnight-ink");
    expect(root.getPropertyValue("--atomic-editor-bg-panel")).toBe("#172335");
    expect(root.getPropertyValue("--atomic-editor-hl-keyword")).toBe("#b898c8");
    expect(root.getPropertyValue("--atomic-editor-hl-string")).toBe("#a9b77f");
  });

  it("defines complete reading typography for all six themes", () => {
    expect(Object.keys(THEMES)).toEqual([
      "paper", "github-light", "editorial",
      "github-dark", "catppuccin-macchiato", "midnight-ink",
    ]);
    for (const definition of Object.values(THEMES)) {
      expect(definition.typography.bodyFont.length).toBeGreaterThan(20);
      expect(definition.typography.headingFont.length).toBeGreaterThan(20);
      expect(definition.typography.measure).toMatch(/ch/);
      expect(Number.parseFloat(definition.typography.bodyLeading)).toBeGreaterThanOrEqual(1.55);
      expect(definition.tokens.background).not.toBe("#000000");
      expect(definition.tokens.editorBackground).not.toBe("#000000");
      expect(definition.tokens.text).not.toBe("#ffffff");
    }
    expect(themeDefinition("paper").typography.measure).toContain("72ch");
    expect(themeDefinition("github-light").typography.headingDivider).toBe("1px");
    expect(themeDefinition("midnight-ink").typography.bodyLeading).toBe("1.84");
  });

  it("keeps primary prose above the WCAG AA contrast threshold", () => {
    for (const definition of Object.values(THEMES)) {
      expect(contrastRatio(definition.tokens.text, definition.tokens.editorBackground)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(definition.tokens.heading, definition.tokens.editorBackground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("publishes interaction, hierarchy and typography variables", () => {
    applyDocumentTheme("editorial");
    const root = document.documentElement;
    expect(root.dataset.quoteStyle).toBe("editorial");
    expect(root.style.getPropertyValue("--sidebar-bg")).toBe("#e9eef3");
    expect(root.style.getPropertyValue("--atomic-editor-current-line-bg")).toBe("#547f9914");
    expect(root.style.getPropertyValue("--atomic-editor-search-bg")).toBe("#e8d9a3a6");
    expect(root.style.getPropertyValue("--atomic-editor-spellcheck")).toBe("#9c4d58");
    expect(root.style.getPropertyValue("--atomic-editor-body-leading")).toBe("1.72");
    expect(root.style.getPropertyValue("--heading-h1-size")).toBe("1.92em");
    expect(readFileSync(resolve("src/editor/theme.ts"), "utf8")).toContain('backgroundColor: "transparent"');
    expect(readFileSync(resolve("packages/atomic-editor/src/atomic-theme.ts"), "utf8")).toContain("backgroundColor: 'transparent'");
  });
});

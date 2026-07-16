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
  applyDocumentTheme,
  isThemeId,
  naiveThemeOverrides,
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

describe("semantic theme system", () => {
  it("keeps separate light/dark selections and only UI metadata in Pinia", () => {
    setActivePinia(createPinia());
    const ui = useUiStore();
    expect(ui.themeId).toBe("paper");
    ui.lightThemeId = "newsprint";
    ui.darkThemeId = "ocean";
    ui.colorMode = "dark";
    expect(ui.themeId).toBe("ocean");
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

    applyDocumentTheme("ocean");
    setEditorTheme(editor, "ocean");

    expect(editor.state.facet(editorThemeIdFacet)).toBe("ocean");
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
    expect(atomicCss).toContain("justify-content: center");
    expect(naiveThemeOverrides("paper")).toHaveProperty("Button");
    expect(naiveThemeOverrides("ocean")).toHaveProperty("Dropdown");
  });

  it("publishes each theme's syntax and body-popover colors to Atomic", () => {
    applyDocumentTheme("paper");
    const root = document.documentElement.style;
    expect(root.getPropertyValue("--atomic-editor-bg-panel")).toBe("#faf9f6");
    expect(root.getPropertyValue("--atomic-editor-fg")).toBe("#292824");
    expect(root.getPropertyValue("--atomic-editor-hl-keyword")).toBe("#7b4f9d");

    applyDocumentTheme("ocean");
    expect(root.getPropertyValue("--atomic-editor-bg-panel")).toBe("#152a36");
    expect(root.getPropertyValue("--atomic-editor-hl-keyword")).toBe("#d6a5ed");
    expect(root.getPropertyValue("--atomic-editor-hl-string")).toBe("#b8d990");
  });
});

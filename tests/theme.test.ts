// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { undo } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEditor, setEditorTheme } from "../src/editor/create-editor";
import { editorThemeIdFacet } from "../src/editor/theme";
import { mermaidThemeFor } from "../src/editor/typora-mode/widgets/mermaid";
import { useUiStore } from "../src/stores/ui";
import { applyDocumentTheme, isThemeId } from "../src/theme";

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.replaceChildren();
  applyDocumentTheme("light");
});

function createThemeView(source: string, onDocumentChange = vi.fn()): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  view = createEditor({
    parent,
    document: source,
    themeId: "light",
    onDocumentChange,
  });
  return view;
}

describe("semantic theme system", () => {
  it("keeps only the semantic theme id in Pinia", () => {
    setActivePinia(createPinia());
    const ui = useUiStore();

    expect(ui.themeId).toBe("light");
    ui.themeId = "dark";
    expect(ui.themeId).toBe("dark");
    expect(isThemeId(ui.themeId)).toBe(true);
    expect("themeVariables" in ui).toBe(false);
  });

  it("applies document tokens and maps Mermaid themes", () => {
    applyDocumentTheme("dark");

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(mermaidThemeFor("dark")).toBe("dark");
    expect(mermaidThemeFor("light")).toBe("default");
  });

  it("switches editor widgets without changing doc, selection, or history", async () => {
    const onDocumentChange = vi.fn();
    const source = [
      "```mermaid",
      "graph TD",
      "A-->B",
      "```",
      "",
      "<div>HTML preview</div>",
      "",
      "outside one",
      "outside two",
    ].join("\n");
    const editor = createThemeView(source, onDocumentChange);
    const firstOutside = source.indexOf("outside one");
    const secondOutside = source.indexOf("outside two");
    editor.dispatch({
      selection: EditorSelection.create([
        EditorSelection.cursor(firstOutside),
        EditorSelection.cursor(secondOutside),
      ]),
    });
    await Promise.resolve();
    editor.dispatch({
      changes: { from: source.length, insert: "!" },
      userEvent: "input.type",
    });
    await Promise.resolve();
    const documentBeforeTheme = editor.state.doc.toString();
    const selectionBeforeTheme = editor.state.selection.toJSON();
    onDocumentChange.mockClear();

    applyDocumentTheme("dark");
    setEditorTheme(editor, "dark");
    await Promise.resolve();

    expect(editor.state.facet(editorThemeIdFacet)).toBe("dark");
    expect(editor.state.doc.toString()).toBe(documentBeforeTheme);
    expect(editor.state.selection.toJSON()).toEqual(selectionBeforeTheme);
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(document.querySelector(".cm-md-mermaid-widget")?.getAttribute("data-theme"))
      .toBe("dark");
    const htmlWidget = document.querySelector<HTMLElement>(".cm-md-html-widget");
    expect(htmlWidget?.dataset.theme).toBe("dark");
    expect(htmlWidget?.shadowRoot?.querySelector("style")?.textContent).toContain(
      "var(--text-primary)",
    );

    expect(undo(editor)).toBe(true);
    await Promise.resolve();
    expect(editor.state.doc.toString()).toBe(source);
    expect(editor.state.facet(editorThemeIdFacet)).toBe("dark");
  });

  it("defers structural widget replacement during composition", async () => {
    const source = "<div>preview</div>\n\noutside";
    const editor = createThemeView(source);
    editor.dispatch({ selection: { anchor: source.length } });
    await Promise.resolve();
    const lightWidget = document.querySelector<HTMLElement>(".cm-md-html-widget");
    expect(lightWidget?.dataset.theme).toBe("light");

    editor.contentDOM.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "中" }),
    );
    applyDocumentTheme("dark");
    setEditorTheme(editor, "dark");

    expect(document.querySelector(".cm-md-html-widget")).toBe(lightWidget);
    expect(lightWidget?.dataset.theme).toBe("light");

    editor.contentDOM.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中" }),
    );
    await Promise.resolve();
    expect(document.querySelector<HTMLElement>(".cm-md-html-widget")?.dataset.theme)
      .toBe("dark");
  });

  it("keeps concrete colors in token definitions instead of Typora rules", () => {
    const appCss = readFileSync(
      resolve("src/styles/app.css"),
      "utf8",
    );
    const typoraCss = readFileSync(
      resolve("src/editor/typora-mode/typora-mode.css"),
      "utf8",
    );

    for (const token of [
      "--editor-bg",
      "--surface-bg",
      "--text-primary",
      "--text-muted",
      "--heading-color",
      "--code-bg",
      "--widget-border",
      "--table-header-bg",
      "--selection-bg",
      "--accent-color",
    ]) {
      expect(appCss).toContain(token);
    }
    expect(appCss).toContain(':root[data-theme="dark"]');
    expect(typoraCss).not.toMatch(/#[\da-f]{3,8}\b/i);
    expect(typoraCss).not.toMatch(/\brgb\(/i);
  });
});

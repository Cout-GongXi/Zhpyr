import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, RangeSet } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { markdownProfile } from "../src/editor/markdown-profile";
import { codeLanguageRegistry, codeLanguageSuggestions } from "../src/editor/code-languages";
import { collectActiveRanges } from "../src/editor/typora-mode/active-range";
import { ReplacementRange } from "../src/editor/typora-mode/decorations/shared";

describe("Markdown profile", () => {
  it("parses the P0 syntax nodes used by Typora Mode", () => {
    const state = EditorState.create({
      doc: "# Title\n\n**bold** *italic* [link](https://example.com)",
      extensions: [markdownProfile],
    });
    const names = new Set<string>();
    const tree = ensureSyntaxTree(state, state.doc.length, 1_000);
    expect(tree).not.toBeNull();
    tree?.iterate({ enter: (node) => void names.add(node.name) });

    expect(names).toContain("ATXHeading1");
    expect(names).toContain("StrongEmphasis");
    expect(names).toContain("Emphasis");
    expect(names).toContain("Link");
  });

  it("parses code, images and the custom math nodes", () => {
    const state = EditorState.create({
      doc: [
        "`code` ![alt](image.png) $x^2 + y^2$",
        "",
        "```ts",
        "const value = 1",
        "```",
        "",
        "$$",
        "\\frac{a}{b}",
        "$$",
      ].join("\n"),
      extensions: [markdownProfile],
    });
    const names = new Set<string>();
    ensureSyntaxTree(state, state.doc.length, 1_000)?.iterate({
      enter: (node) => void names.add(node.name),
    });

    expect(names).toContain("InlineCode");
    expect(names).toContain("Image");
    expect(names).toContain("FencedCode");
    expect(names).toContain("InlineMath");
    expect(names).toContain("BlockMath");
    expect(names).toContain("MathText");
  });

  it("reveals the full syntax owner when the cursor enters it", () => {
    const text = "before **粗体** after";
    const state = EditorState.create({
      doc: text,
      selection: { anchor: text.indexOf("粗") },
      extensions: [markdownProfile],
    });
    const ranges = collectActiveRanges(state);
    expect(ranges).toContainEqual({
      from: text.indexOf("**"),
      to: text.lastIndexOf("**") + 2,
    });
  });

  it("reveals a heading when the cursor is at its opening boundary", () => {
    const state = EditorState.create({
      doc: "# Heading",
      selection: { anchor: 0 },
      extensions: [markdownProfile],
    });
    expect(collectActiveRanges(state)).toContainEqual({ from: 0, to: 9 });
  });

  it("reveals the current list item without revealing neighboring items", () => {
    const text = "- first\n- [ ] 当前任务\n- last";
    const state = EditorState.create({
      doc: text,
      selection: { anchor: text.indexOf("当前") },
      extensions: [markdownProfile],
    });

    expect(collectActiveRanges(state)).toContainEqual({
      from: text.indexOf("- [ ]"),
      to: text.indexOf("\n- last"),
    });
  });

  it("reveals the containing quote when its content is active", () => {
    const text = "> 第一行\n> 第二行\n\noutside";
    const state = EditorState.create({
      doc: text,
      selection: { anchor: text.indexOf("第二") },
      extensions: [markdownProfile],
    });

    expect(collectActiveRanges(state)).toContainEqual({
      from: 0,
      to: text.indexOf("\n\noutside"),
    });
  });

  it("reveals both endpoint owners for a single-line selection", () => {
    const text = "**first** plain [second](https://example.com)";
    const state = EditorState.create({
      doc: text,
      selection: {
        anchor: text.indexOf("first"),
        head: text.indexOf("second"),
      },
      extensions: [markdownProfile],
    });

    expect(collectActiveRanges(state)).toEqual([
      { from: 0, to: "**first**".length },
      { from: text.indexOf("[second]"), to: text.length },
    ]);
  });

  it("reveals endpoint owners and intersecting replacements for multi-line selections", () => {
    const text = "**first**\nplain\n![middle](image.png)\nplain\n[last](url)";
    const imageFrom = text.indexOf("![middle]");
    const imageTo = imageFrom + "![middle](image.png)".length;
    const state = EditorState.create({
      doc: text,
      selection: {
        anchor: text.indexOf("first"),
        head: text.indexOf("last"),
      },
      extensions: [markdownProfile],
    });
    const replacements = RangeSet.of([
      new ReplacementRange("image").range(imageFrom, imageTo),
      new ReplacementRange("math").range(text.length - 2, text.length),
    ]);

    expect(collectActiveRanges(state, replacements)).toEqual([
      { from: 0, to: "**first**".length },
      { from: imageFrom, to: imageTo },
      { from: text.indexOf("[last]"), to: text.length },
    ]);
  });

  it("registers the locked language set and prefix suggestions centrally", () => {
    expect(codeLanguageRegistry.map((language) => language.id)).toEqual([
      "javascript", "typescript", "jsx", "tsx", "json", "html", "css", "vue",
      "java", "python", "c", "cpp", "rust", "go", "sql", "shell", "yaml",
      "xml", "markdown",
    ]);
    expect(codeLanguageSuggestions("j").map((language) => language.name)).toEqual(
      expect.arrayContaining(["Java", "JavaScript"]),
    );
  });
});

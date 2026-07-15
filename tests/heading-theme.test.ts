import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { markdownProfile } from "../src/editor/markdown-profile";

describe("standard heading presentation", () => {
  it("parses only standard H1-H6 headings", () => {
    const state = EditorState.create({
      doc: "# one\n###### six\n####### plain",
      extensions: [markdownProfile],
    });
    const headings: string[] = [];
    syntaxTree(state).iterate({
      enter(node) {
        if (node.name.includes("Heading")) headings.push(node.name);
      },
    });
    expect(headings).toEqual(["ATXHeading1", "ATXHeading6"]);
  });

  it("uses theme tokens and removes heading link underlines", () => {
    const css = readFileSync(
      resolve("src/editor/typora-mode/typora-mode.css"),
      "utf8",
    );
    expect(css).toContain("font-size: var(--heading-h1-size)");
    expect(css).toMatch(/\.cm-md-heading \.cm-md-link[\s\S]*text-decoration: none/);
    expect(css).not.toContain("letter-spacing: -");
  });
});

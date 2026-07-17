// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { editorFontStack } from "../src/editor/fonts";

describe("editor font stacks", () => {
  it("uses reliable system, serif, sans-serif and monospace stacks", () => {
    expect(editorFontStack("system")).toContain("-apple-system");
    expect(editorFontStack("sans")).toContain("ui-sans-serif");
    expect(editorFontStack("serif")).toContain("ui-serif");
    expect(editorFontStack("mono")).toContain("ui-monospace");
  });

  it("maps imported ids to isolated FontFace families and sanitizes custom names", () => {
    const id = "a".repeat(64);
    expect(editorFontStack(`imported:${id}`)).toContain(`ZphyrImported-${id}`);
    expect(editorFontStack('Unsafe"; color:red')).not.toContain(";");
  });
});

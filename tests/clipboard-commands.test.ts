// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { markdownToPlainText, markdownToSafeHtml } from "../src/editor/clipboard-commands";

describe("formatted clipboard conversion", () => {
  it("converts selected Markdown to semantic HTML and readable plain text", () => {
    const markdown = "## Heading\n\n- **bold**\n- [link](https://example.com)";
    const html = markdownToSafeHtml(markdown);
    expect(html).toContain("<h2>Heading</h2>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain('href="https://example.com"');
    const plain = markdownToPlainText(markdown);
    expect(plain).toContain("Heading");
    expect(plain).toContain("bold");
    expect(plain).not.toContain("**");
  });

  it("sanitizes raw dangerous HTML before copying", () => {
    const html = markdownToSafeHtml('<script>alert(1)</script><p onclick="bad()">safe</p>');
    expect(html).not.toContain("script");
    expect(html).not.toContain("onclick");
    expect(html).toContain("safe");
  });
});

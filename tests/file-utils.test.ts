import { describe, expect, it } from "vitest";
import { fileNameFromPath } from "../src/editor/files/tauri-files";

describe("file path UI helpers", () => {
  it("extracts names from macOS and Windows paths", () => {
    expect(fileNameFromPath("/Users/test/文档.md")).toBe("文档.md");
    expect(fileNameFromPath("C:\\Users\\test\\文档.md")).toBe("文档.md");
  });
});

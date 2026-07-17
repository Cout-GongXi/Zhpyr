import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function readSource(path: string): string {
  return readFileSync(resolve(path), "utf8");
}

describe("native titlebar interactions", () => {
  it("uses native drag and maximize APIs without moving the window manually", () => {
    const app = readSource("src/App.vue");

    expect(app).toContain('import("@tauri-apps/api/window")');
    expect(app).toContain("appWindow.startDragging()");
    expect(app).toContain("appWindow.toggleMaximize()");
    expect(app).toContain("isInteractiveTitlebarTarget(event.target)");
    expect(app).not.toContain("setPosition(");
    expect(app).not.toContain("mousemove");
  });

  it("grants only the required native window operations", () => {
    const capability = JSON.parse(
      readSource("src-tauri/capabilities/default.json"),
    ) as { permissions: string[] };

    expect(capability.permissions).toContain("core:window:allow-start-dragging");
    expect(capability.permissions).toContain("core:window:allow-toggle-maximize");
  });

  it("does not impose a minimum width on any desktop editor window", () => {
    const config = readSource("src-tauri/tauri.conf.json");
    const editorPane = readSource("src/components/EditorPane.vue");
    const workspace = readSource("src/workspace/tauri-workspace.ts");

    expect(config).not.toContain('"minWidth"');
    expect(editorPane).not.toContain("minWidth:");
    expect(workspace).not.toContain("minWidth:");
  });
});

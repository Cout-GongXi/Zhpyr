// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import {
  CommandRegistry,
  commandFromKeyboardEvent,
} from "../src/commands/registry";

describe("CommandRegistry", () => {
  it("routes shared commands and unregisters only the active handler", async () => {
    const registry = new CommandRegistry();
    const handler = vi.fn();
    const unregister = registry.register("file.save", handler);
    expect(await registry.execute("file.save")).toBe(true);
    expect(handler).toHaveBeenCalledOnce();
    unregister();
    expect(await registry.execute("file.save")).toBe(false);
  });

  it("maps platform shortcuts without handling IME input", () => {
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "s", metaKey: true })))
      .toBe("file.save");
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "S", ctrlKey: true, shiftKey: true })))
      .toBe("file.saveAs");
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "/", metaKey: true })))
      .toBe("view.toggleSourceMode");
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "I", ctrlKey: true, shiftKey: true })))
      .toBe("edit.insertImage");
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "n", metaKey: true, isComposing: true })))
      .toBeNull();
  });
});

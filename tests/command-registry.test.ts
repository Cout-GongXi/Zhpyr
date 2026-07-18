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
      .toEqual({ id: "file.save" });
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "S", ctrlKey: true, shiftKey: true })))
      .toEqual({ id: "file.saveAs" });
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "/", metaKey: true })))
      .toEqual({ id: "view.toggleSourceMode" });
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "I", ctrlKey: true, shiftKey: true })))
      .toEqual({ id: "edit.insertImage" });
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "n", metaKey: true, isComposing: true })))
      .toBeNull();
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "3", metaKey: true })))
      .toEqual({ id: "paragraph.heading", argument: "3" });
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "q", metaKey: true, altKey: true })))
      .toEqual({ id: "paragraph.quote" });
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true })))
      .toEqual({ id: "view.search" });
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "1", metaKey: true, ctrlKey: true })))
      .toEqual({ id: "view.outline" });
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "-", ctrlKey: true })))
      .toEqual({ id: "paragraph.demote" });
    expect(commandFromKeyboardEvent(new KeyboardEvent("keydown", { key: "-", altKey: true })))
      .toEqual({ id: "format.comment" });
  });
});

import { describe, expect, it, vi } from "vitest";
import type { DocumentTab } from "../src/session/models";
import {
  executeBatchClose,
  tabIdsForCloseAction,
} from "../src/session/tab-actions";

function tab(id: string): DocumentTab {
  return {
    id,
    documentId: `document-${id}`,
    title: `${id}.md`,
    path: `/notes/${id}.md`,
    encoding: "UTF-8",
    dirty: false,
    externalConflict: false,
    loading: "idle",
  };
}

describe("tab close actions", () => {
  const tabs = [tab("one"), tab("two"), tab("three")];

  it("resolves one, right-side and all close scopes in tab order", () => {
    expect(tabIdsForCloseAction(tabs, "two", "close")).toEqual(["two"]);
    expect(tabIdsForCloseAction(tabs, "two", "close-right")).toEqual(["three"]);
    expect(tabIdsForCloseAction(tabs, "three", "close-right")).toEqual([]);
    expect(tabIdsForCloseAction(tabs, "two", "close-all")).toEqual(["one", "two", "three"]);
  });

  it("saves every dirty target before closing any tab", async () => {
    const events: string[] = [];
    const result = await executeBatchClose(
      ["one", "two", "three"],
      new Set(["one", "three"]),
      "save-all",
      {
        save: vi.fn(async (id) => { events.push(`save:${id}`); return true; }),
        close: vi.fn(async (id) => { events.push(`close:${id}`); }),
      },
    );

    expect(result).toBe("closed");
    expect(events).toEqual([
      "save:one", "save:three", "close:one", "close:two", "close:three",
    ]);
  });

  it("does not close any tab when saving fails or the unified prompt is cancelled", async () => {
    const close = vi.fn(async () => undefined);
    const failed = await executeBatchClose(
      ["one", "two"],
      new Set(["one", "two"]),
      "save-all",
      { save: vi.fn(async (id) => id !== "two"), close },
    );
    expect(failed).toBe("save-failed");
    expect(close).not.toHaveBeenCalled();

    expect(await executeBatchClose(
      ["one"],
      new Set(["one"]),
      "cancel",
      { save: vi.fn(), close },
    )).toBe("cancelled");
    expect(close).not.toHaveBeenCalled();
  });

  it("discards all targets without saving", async () => {
    const save = vi.fn();
    const close = vi.fn(async () => undefined);
    expect(await executeBatchClose(
      ["one", "two"],
      new Set(["one"]),
      "discard-all",
      { save, close },
    )).toBe("closed");
    expect(save).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(2);
  });
});

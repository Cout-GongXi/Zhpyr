// @vitest-environment jsdom

import { undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DocumentSync } from "../src/editor/sync/types";
import {
  DocumentSessionManager,
  normalizeDocumentPath,
} from "../src/session/document-session-manager";
import { typoraLayoutDecorationField } from "../src/editor/typora-mode";
import {
  APP_SESSION_SCHEMA_VERSION,
  isPersistedAppSession,
} from "../src/session/models";

let view: EditorView | null = null;

function createManager(options: ConstructorParameters<typeof DocumentSessionManager>[1] = {}) {
  const parent = document.createElement("div");
  document.body.append(parent);
  view = new EditorView({ parent, state: EditorState.create({ doc: "" }) });
  return new DocumentSessionManager(view, options);
}

function tab(id: string, path: string | null = `/notes/${id}.md`) {
  return {
    id,
    documentId: `document-${id}`,
    title: `${id}.md`,
    path,
    encoding: "UTF-8",
    dirty: false,
    externalConflict: false,
    loading: "idle" as const,
  };
}

function sync(): DocumentSync {
  return {
    push: vi.fn(),
    flush: vi.fn(async () => undefined),
    dispose: vi.fn(async () => undefined),
  };
}

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.replaceChildren();
});

describe("DocumentSessionManager", () => {
  it("keeps independent text, selection, history, dirty state, sync, and geometry", () => {
    const manager = createManager();
    const firstSync = sync();
    const secondSync = sync();
    const first = manager.add({
      tab: tab("one"),
      document: "one",
      themeId: "light",
      editorMode: "source",
      sync: firstSync,
    });
    view!.dispatch({ changes: { from: 3, insert: " edited" }, selection: { anchor: 10 } });

    const second = manager.add({
      tab: tab("two"),
      document: "two",
      themeId: "light",
      editorMode: "source",
      sync: secondSync,
    });
    view!.dispatch({ changes: { from: 3, insert: " changed" } });
    expect(undo(view!)).toBe(true);
    expect(view!.state.doc.toString()).toBe("two");

    manager.switchTo("one");
    expect(view!.state.doc.toString()).toBe("one edited");
    expect(view!.state.selection.main.anchor).toBe(10);
    expect(undo(view!)).toBe(true);
    expect(view!.state.doc.toString()).toBe("one");
    expect(first.tab.dirty).toBe(true);
    expect(second.tab.dirty).toBe(true);
    expect(firstSync.push).toHaveBeenCalled();
    expect(secondSync.push).toHaveBeenCalled();
    expect(first.geometryRegistry).not.toBe(second.geometryRegistry);
  });

  it("keeps the active tab's document and Typora decorations isolated after queued refreshes", async () => {
    const manager = createManager();
    manager.add({
      tab: tab("one"),
      document: "# First\n\n**first body**\n\n```ts\nconst first = true\n```",
      themeId: "light",
      editorMode: "typora",
    });
    manager.add({
      tab: tab("two"),
      document: "# Second\n\n**second body**\n\n```js\nconst second = true\n```",
      themeId: "light",
      editorMode: "typora",
    });
    manager.switchTo("one");
    manager.switchTo("two");
    await Promise.resolve();
    await Promise.resolve();

    expect(view!.state.doc.toString()).toContain("second body");
    expect(view!.state.doc.toString()).not.toContain("first body");
    const classes: string[] = [];
    view!.state.field(typoraLayoutDecorationField).between(0, view!.state.doc.length, (_from, _to, decoration) => {
      if (typeof decoration.spec.class === "string") classes.push(decoration.spec.class);
    });
    expect(classes.some((className) => className.includes("cm-md-heading-1"))).toBe(true);

    manager.switchTo("one");
    await Promise.resolve();
    expect(view!.state.doc.toString()).toContain("first body");
    expect(view!.state.doc.toString()).not.toContain("second body");
  });

  it("repairs an already-active tab when the reusable view was left on another state", () => {
    const manager = createManager();
    manager.add({
      tab: tab("one"),
      document: "# First document",
      themeId: "light",
      editorMode: "typora",
    });
    const second = manager.add({
      tab: tab("two"),
      document: "# Second document",
      themeId: "light",
      editorMode: "typora",
    });

    manager.switchTo("one");
    // Simulates an obsolete asynchronous UI callback applying the wrong state
    // after the tab metadata already says that "one" is active.
    view!.setState(second.state);
    expect(view!.state.doc.toString()).toContain("Second document");

    // Choosing another tab first must not overwrite the saved first state.
    manager.switchTo("two");
    manager.switchTo("one");
    expect(manager.switchTo("one")).toBe(true);
    expect(manager.session("one")?.state).toBe(view!.state);
    expect(view!.state.doc.toString()).toContain("First document");
    expect(view!.state.doc.toString()).not.toContain("Second document");
  });

  it("focuses an existing tab for the same normalized path", () => {
    const manager = createManager();
    const first = manager.add({
      tab: tab("one", "C:\\Notes\\Readme.md"),
      document: "first",
      themeId: "light",
      editorMode: "source",
    });
    const duplicate = manager.add({
      tab: tab("duplicate", "c:/notes/readme.md"),
      document: "duplicate",
      themeId: "light",
      editorMode: "source",
    });

    expect(duplicate).toBe(first);
    expect(manager.tabOrder()).toEqual(["one"]);
    expect(manager.activeTabId()).toBe("one");
    expect(normalizeDocumentPath("C:\\Notes\\Readme.md")).toBe("c:/notes/readme.md");
  });

  it("requires a dirty close decision and releases sync, backend, and geometry", async () => {
    const closeDocument = vi.fn(async () => undefined);
    const save = vi.fn(async () => true);
    const manager = createManager({ onCloseDocument: closeDocument, onSave: save });
    const documentSync = sync();
    const session = manager.add({
      tab: tab("one"),
      document: "one",
      themeId: "light",
      editorMode: "source",
      sync: documentSync,
    });
    view!.dispatch({ changes: { from: 3, insert: "!" } });

    expect(await manager.close("one")).toBe("needs-confirmation");
    expect(await manager.close("one", "cancel")).toBe("cancelled");
    expect(await manager.close("one", "save")).toBe("closed");
    expect(save).toHaveBeenCalledWith(session);
    expect(documentSync.dispose).toHaveBeenCalledOnce();
    expect(closeDocument).toHaveBeenCalledWith("document-one");
    expect(session.geometryRegistry.size).toBe(0);
  });

  it("routes watcher conflicts by document id and preserves deleted file text", () => {
    const manager = createManager();
    manager.add({
      tab: tab("one"),
      document: "unsaved memory text",
      themeId: "light",
      editorMode: "source",
    });

    expect(manager.markConflictByDocumentId("document-one")).toBe(true);
    manager.markDeleted("/notes/one.md");
    expect(manager.session("one")?.tab.externalConflict).toBe(true);
    expect(view!.state.doc.toString()).toBe("unsaved memory text");
  });

  it("flushes every document sync before a recovery snapshot is persisted", async () => {
    const manager = createManager();
    const firstSync = sync();
    const secondSync = sync();
    manager.add({
      tab: tab("one"),
      document: "one",
      themeId: "light",
      editorMode: "source",
      sync: firstSync,
    });
    manager.add({
      tab: tab("two"),
      document: "two",
      themeId: "light",
      editorMode: "source",
      sync: secondSync,
    });

    await manager.flushAll();

    expect(firstSync.flush).toHaveBeenCalledOnce();
    expect(secondSync.flush).toHaveBeenCalledOnce();
  });

  it("rejects unknown session schemas without partially restoring them", () => {
    const valid = {
      schemaVersion: APP_SESSION_SCHEMA_VERSION,
      workspace: null,
      tabs: [],
      tabOrder: [],
      activeTabId: null,
      ui: {
        theme: "light",
        fontFamily: "system",
        defaultEditorMode: "typora",
        sidebarVisible: true,
        restoreLastSession: true,
      },
      drafts: [],
    };
    expect(isPersistedAppSession(valid)).toBe(true);
    expect(isPersistedAppSession({ ...valid, schemaVersion: 999 })).toBe(false);
  });
});

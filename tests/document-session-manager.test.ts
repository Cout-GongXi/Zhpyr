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
import { editorModeFacet } from "../src/editor/core/create-editor";
import {
  APP_SESSION_SCHEMA_VERSION,
  isPersistedAppSession,
  migratePersistedAppSession,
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

describe("DocumentSessionManager with Atomic EditorState", () => {
  it("keeps selection-only transactions out of Rope sync", () => {
    const onTabsChange = vi.fn();
    const onDocumentContentChange = vi.fn();
    const manager = createManager({ onTabsChange, onDocumentContentChange });
    const documentSync = sync();
    manager.add({
      tab: tab("one"),
      document: "text",
      themeId: "light",
      editorMode: "source",
      sync: documentSync,
    });
    onTabsChange.mockClear();

    view!.dispatch({ selection: { anchor: 2 } });
    expect(documentSync.push).not.toHaveBeenCalled();
    expect(onDocumentContentChange).not.toHaveBeenCalled();

    view!.dispatch({ changes: { from: 4, insert: "!" } });
    expect(documentSync.push).toHaveBeenCalledOnce();
    expect(onDocumentContentChange).toHaveBeenCalledOnce();
    expect(onTabsChange).toHaveBeenCalledOnce();
  });

  it("keeps each tab's Markdown, selection, history, dirty state and sync independent", () => {
    const manager = createManager();
    const firstSync = sync();
    const secondSync = sync();
    const first = manager.add({
      tab: tab("one"),
      document: "one",
      themeId: "light",
      editorMode: "wysiwyg",
      sync: firstSync,
    });
    view!.dispatch({ changes: { from: 3, insert: " edited" }, selection: { anchor: 10 } });

    const second = manager.add({
      tab: tab("two"),
      document: "two",
      themeId: "light",
      editorMode: "wysiwyg",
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
  });

  it("detaches a tab without disposing its Rope sync for window handoff", () => {
    const onCloseDocument = vi.fn(async () => undefined);
    const manager = createManager({ onCloseDocument });
    const documentSync = sync();
    manager.add({
      tab: tab("one", null),
      document: "unsaved handoff",
      themeId: "paper",
      editorMode: "wysiwyg",
      sync: documentSync,
    });
    manager.add({
      tab: tab("two"),
      document: "remaining",
      themeId: "paper",
      editorMode: "wysiwyg",
      sync: sync(),
    });

    expect(manager.detach("one")).toBe(true);
    expect(manager.session("one")).toBeNull();
    expect(manager.tabOrder()).toEqual(["two"]);
    expect(documentSync.dispose).not.toHaveBeenCalled();
    expect(onCloseDocument).not.toHaveBeenCalled();
  });

  it("reconfigures the active tab in place so the cursor remains the mode-switch anchor", () => {
    const manager = createManager();
    const source = Array.from({ length: 40 }, (_, index) => `paragraph ${index}`).join("\n\n");
    manager.add({
      tab: tab("one"),
      document: source,
      themeId: "light",
      editorMode: "wysiwyg",
    });
    const cursor = source.indexOf("paragraph 31") + 5;
    view!.dispatch({ selection: { anchor: cursor } });
    const setState = vi.spyOn(view!, "setState");

    manager.setEditorMode("source");

    expect(setState).not.toHaveBeenCalled();
    expect(view!.state.selection.main.head).toBe(cursor);
    expect(view!.state.facet(editorModeFacet)).toBe("source");
  });

  it("repairs a reusable view left on another tab state", () => {
    const manager = createManager();
    const first = manager.add({
      tab: tab("one"),
      document: "# First document",
      themeId: "light",
      editorMode: "wysiwyg",
    });
    const second = manager.add({
      tab: tab("two"),
      document: "# Second document",
      themeId: "light",
      editorMode: "wysiwyg",
    });

    manager.switchTo("one");
    view!.setState(second.state);
    manager.switchTo("two");
    manager.switchTo("one");

    expect(manager.session("one")?.state).toBe(view!.state);
    expect(view!.state.doc.toString()).toBe(first.state.doc.toString());
    expect(view!.state.doc.toString()).toContain("First document");
  });

  it("focuses the existing tab for the same normalized path", () => {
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
    expect(normalizeDocumentPath("C:\\Notes\\Readme.md")).toBe("c:/notes/readme.md");
  });

  it("requires a dirty close decision and releases sync/backend state", async () => {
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
  });

  it("marks watcher conflicts without losing Markdown", () => {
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

  it("flushes every Rope sync before persistence", async () => {
    const manager = createManager();
    const firstSync = sync();
    const secondSync = sync();
    manager.add({ tab: tab("one"), document: "one", themeId: "light", editorMode: "source", sync: firstSync });
    manager.add({ tab: tab("two"), document: "two", themeId: "light", editorMode: "source", sync: secondSync });
    await manager.flushAll();
    expect(firstSync.flush).toHaveBeenCalledOnce();
    expect(secondSync.flush).toHaveBeenCalledOnce();
  });

  it("migrates schema v1 Typora settings while preserving tabs and drafts", () => {
    const legacy = {
      schemaVersion: 1,
      workspace: "/notes",
      tabs: [{ id: "one" }],
      tabOrder: ["one"],
      activeTabId: "one",
      ui: {
        theme: "light",
        fontFamily: "system",
        defaultEditorMode: "typora",
        sidebarVisible: true,
        restoreLastSession: true,
      },
      drafts: [{ tabId: "one", documentId: "doc", draftId: "draft", diskHash: null }],
    };
    const migrated = migratePersistedAppSession(legacy);
    expect(migrated?.schemaVersion).toBe(APP_SESSION_SCHEMA_VERSION);
    expect(migrated?.ui.defaultEditorMode).toBe("wysiwyg");
    expect(migrated?.ui).toMatchObject({
      colorMode: "light",
      lightTheme: "paper",
      darkTheme: "catppuccin-macchiato",
      fontSize: 17,
      documentZoom: 100,
      startupBehavior: "last-workspace-files",
      sidebarView: "files",
      recentFiles: [],
    });
    expect(migrated?.tabs).toEqual(legacy.tabs);
    expect(migrated?.drafts).toEqual(legacy.drafts);
    expect(isPersistedAppSession(migrated)).toBe(true);
    expect(migratePersistedAppSession({ ...legacy, schemaVersion: 999 })).toBeNull();
    expect(isPersistedAppSession({ ...migrated, ui: { ...migrated?.ui, lightTheme: "invalid" } })).toBe(false);
  });

  it("migrates schema v3 theme ids to the six-theme registry", () => {
    const previous = {
      schemaVersion: 3,
      workspace: null,
      tabs: [],
      tabOrder: [],
      activeTabId: null,
      drafts: [],
      ui: {
        colorMode: "dark",
        lightTheme: "newsprint",
        darkTheme: "ocean",
        fontFamily: "system",
        fontSize: 17,
        documentZoom: 100,
        enableModWheelZoom: false,
        defaultEditorMode: "wysiwyg",
        sidebarVisible: true,
        showSidebarOnStartup: true,
        startupBehavior: "last-workspace-files",
        startupDirectory: null,
        autoSaveOnTabSwitch: false,
        autoSaveOnWindowBlur: false,
      },
    };
    const migrated = migratePersistedAppSession(previous);
    expect(migrated?.ui.lightTheme).toBe("editorial");
    expect(migrated?.ui.darkTheme).toBe("midnight-ink");
    expect(isPersistedAppSession(migrated)).toBe(true);
  });
});

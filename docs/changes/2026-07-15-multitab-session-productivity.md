# Ship multi-tab sessions, recovery, commands, and productivity shell

## Behavior

Zphyr now displays a document tab bar and reuses one `EditorView` while switching independent per-tab `EditorState` objects. Opening the same normalized path focuses the existing tab; watcher events route by document ID; workspace directory/file renames update every affected tab; deletion marks recoverable conflicts without dropping memory text. Dirty close explicitly offers save, discard, or cancel.

Tauri exposes `close_document`, app-data session metadata, and atomic Rope draft commands. A debounced recovery snapshot flushes every document sync before writing dirty Rope drafts, and shutdown queues a final captured snapshot without depending on a live pixel viewport. Startup restores the workspace registration, tab order, active tab, selections, document anchors, dirty drafts, UI settings, and disk-hash conflicts. Native menus, titlebar buttons, and shortcuts share stable command IDs. Settings cover theme, font, default mode, sidebar, and last-session restore.

A real headless Chrome regression generates 1 MiB and 20 MiB mixed documents, performs continuous and fast wheel input in both directions, toggles theme/width, waits for image/Mermaid completion, rejects scroll-time editor transactions or reverse anchors, enforces at most 2 px settled drift, and checks the 32 ms incremental P95 budget.

## Impact

Users can work across documents without losing undo history, selection, sync revision, dirty state, or in-memory text. Crash/exit recovery no longer depends on serializing Markdown through Pinia or Vue. The unused Milkdown/Crepe dependency has been removed so the shipped editor remains CodeMirror-only. All command surfaces execute the same handlers, and CI gains browser-level scroll coverage against system Chrome.

## Verification

- `npm run typecheck`
- `npm run test:run -- tests/document-session-manager.test.ts tests/command-registry.test.ts tests/app-shell.test.ts tests/sidebar-shell.test.ts`
- `cargo test --manifest-path src-tauri/Cargo.toml` (21 tests)
- `ZPHYR_SCROLL_SIZES=1 npm run test:scroll` (P95 0.30 ms)
- `ZPHYR_SCROLL_SIZES=20 npm run test:scroll` (P95 1.70 ms)

## Compatibility

Session schema version 1 is new and unknown future schemas are rejected safely. Existing Markdown files are unchanged. Runtime behavior remains targeted at macOS and Windows; the Chrome test uses `CHROME_PATH` when the browser is not in a standard location.

# Stabilize widget geometry and introduce the session core

## Behavior

Block images, display math, Mermaid, HTML, and tables now keep a fixed outer height while pending, error, and final content changes inside. Geometry measurements write to a document-owned `WidgetGeometryRegistry` and request CodeMirror measurement without dispatching a transaction or rebuilding the widget. Large streamed documents defer the Typora geometry extension until all text is loaded, then enable the complete layer in one non-history transaction.

The new `DocumentSessionManager` keeps independent `EditorState`, selection, undo history, sync object, outline, conflict metadata, document anchor, and geometry registry for every tab while switching a single `EditorView` between states.

## Impact

Scrolling no longer participates in a measurement-to-transaction feedback loop, and geometry records cannot evict unrelated documents through a global 256-entry LRU. The session core provides duplicate-path focus, dirty-close decisions, document-ID conflict routing, rename/delete handling, and schema-checked persisted tab metadata.

## Verification

- `npm run typecheck`
- `npm run test:run -- tests/document-session-manager.test.ts tests/media-code-math.test.ts tests/source-mode.test.ts`
- Widget tests assert persistent offscreen layout, no scroll decoration transaction, session-isolated geometry, and theme-specific measurements.
- Session tests cover independent undo/history/dirty/sync, duplicate normalized paths, close confirmation, deletion conflicts, and schema rejection.

## Compatibility

Markdown, document sync revisions, IME behavior, and file formats are unchanged. Geometry records are in-memory and scoped to a document session; no data migration is required.

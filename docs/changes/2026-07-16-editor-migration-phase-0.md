# Establish the Atomic editor migration baseline

## Behavior

The existing Typora-mode preview remains the only active preview implementation. A serializable, module-level Atomic preview feature map now defines every planned migration unit and defaults each one to disabled. It does not store Markdown, syntax trees, decorations, widget state, or session data.

The baseline test suite already covers source/preview switching, tables, images, math, Mermaid, HTML, footnotes, outline updates, session switching, IME composition, undo/redo, UTF-16 synchronization, and document-position scroll behavior. The new feature-flag tests make the initial disabled migration boundary explicit.

## Impact

There is no visible editor behavior change. Later phases can enable one preview module at a time without introducing a second `EditorView` or a second document-text source.

Performance baseline recorded on macOS 15.7.7 (Node 26.4.0, npm 11.17.0): `npm run benchmark:core` completed in 376 ms; the 30,000-paragraph large-document incremental edit test completed in 16 ms. This is a repeatable guardrail, not a cross-machine performance guarantee.

## Verification

- `npm run benchmark:core`
- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check`
- `git diff --check`

Manual follow-up before enabling Atomic modules: verify source/preview round trips, IME composition, undo/redo, tab isolation, and document-position scroll restoration on supported desktop platforms.

## Compatibility

No compatibility impact. Markdown remains the sole document source, the Rust Rope edit/revision/snapshot protocol is unchanged, and all preview modules continue to use the legacy implementation until their migration phase explicitly enables them.

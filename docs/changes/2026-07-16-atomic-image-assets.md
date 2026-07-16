# Atomic image assets

## Behavior

Saved Markdown documents can import raster images through the Edit menu,
`Shift+Mod+I`, native file drag-and-drop, or image clipboard paste. Imported
files are written to the document's `assets/` directory and Atomic inserts the
relative Markdown image destination. Multiple images are inserted in one
Markdown history event. The Atomic image context menu supports scaling, copying
remote or local images into `assets/`, revealing local files, renaming, moving,
and an internal cut/copy/paste file workflow.

Undoing or redoing an Atomic asset transaction also undoes or redoes its file
operation. Unsaved documents request a save before import. If a multi-image
import fails, already-created files are rolled back before Markdown changes.

## Impact

Gesture handling, Markdown serialization, image menus, and the link between
Markdown history and asset history live in `packages/atomic-editor`. The Vue
host only supplies Tauri platform services and forwards native file-drop paths.
Rust owns path validation, bounded remote downloads, raster signature and
dimension validation, collision-free names, atomic writes, and a bounded
128-operation file history. Markdown remains the only document text source.

## Verification

- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check`
- `npm run benchmark:atomic`

Atomic tests cover path import, exact Markdown insertion, multi-file rollback,
context-menu mutation, and file undo/redo following Markdown history. Rust tests
cover external-file and byte imports, raster rejection, atomic copy/move, path
containment, conflicts, and file undo/redo.

## Compatibility

The same platform interface is used on macOS and Windows. Supported imports are
PNG, JPEG, GIF, WebP, AVIF, and BMP up to 32 MiB, with dimensions capped at
32,768 pixels per side and 100 million pixels total. Existing local, remote,
data, and HTML image Markdown remains readable without migration. Rust Rope,
UTF-16 revisions, IME guards, Tauri, Vue 3, and source mode are unchanged.

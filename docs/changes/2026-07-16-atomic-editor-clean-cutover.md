# Atomic Editor clean cutover

## Behavior

Zphyr now uses the repository-owned `@zphyr/atomic-editor` fork as its only
WYSIWYG implementation. The same Markdown `EditorState.doc` switches between
`wysiwyg` and `source` compartments. Atomic provides headings, inline marks,
links, lists, task boxes, code, tables, images, its table context menu, local
image loading, image scaling and IME-safe editing.

The previous custom WYSIWYG, Vue table overlay, outline UI, math, Mermaid,
general HTML preview, footnote rendering and advanced asset-operation UI have
been removed. Unsupported rich blocks remain editable as raw Markdown.

## Impact

The private fork is based on Atomic Editor 0.6.2 commit
`b6ed65f01bde4510031bc7a495520bc1a7688c66` and retains its MIT license.
React/demo code is not included. Inline preview is viewport-local; block
decorations advance incrementally with the Lezer tree. Streamed documents stay
in lightweight source mode until loading finishes.

Session schema v2 migrates the old `typora` setting to `wysiwyg` without
discarding tabs, selections, positions or dirty draft references. No editor
backend, feature flag, compatibility adapter or dead legacy module remains.

## Verification

- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check`
- `npm run test:scroll`
- `npm run benchmark:atomic`

Atomic contract tests cover exact Markdown ownership, row-local table edits,
table IME, local image context, image scale serialization, mode/history
preservation, multi-tab isolation and multi-megabyte input.

## Compatibility

Markdown files and the Rust UTF-16/revision protocol are unchanged. Existing
session v1 tabs and dirty drafts migrate to schema v2. Images scaled by older
versions using safe `<img style="zoom:…">` remain readable. Advanced rich
previews temporarily display their original Markdown until implemented inside
the Atomic fork.

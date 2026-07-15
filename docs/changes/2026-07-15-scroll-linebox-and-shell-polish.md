# Stabilize text line geometry and integrate the top shell

## Behavior

Typora headings, fenced-code markers, code lines, active math source, table source, and HTML source now share the editor's fixed measured line box. First/last source-panel edges use inset shadows instead of vertical border or padding geometry. The CodeMirror scroller disables browser overflow anchoring and smooth scrolling so CodeMirror is the only owner of scroll correction. Width-bucket changes retain earlier geometry records instead of deleting them.

Document tabs now live inside the single 42 px titlebar. Tab close buttons are persistently visible and use a larger target. The active sidebar button uses a subtle neutral hover surface instead of the blue accent fill. Sidebar branding and file/outline tabs move upward. The bottom-right status displays only the editing mode and current document character count.

README now uses the conventional Project, Installation, Usage, Contributing, and License sections.

## Impact

First-pass scrolling through documents with many headings and editable source panels no longer causes CodeMirror to replace default-height estimates with unrelated line heights. The application shell uses less vertical space, tabs and close actions are easier to discover, and status information is reduced to the requested editing context.

## Verification

- `npm run typecheck`
- `npm run test:run`
- `npm run test:scroll`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- Browser inspection of the integrated titlebar, sidebar toggle states, sidebar alignment, tab close controls, and character counter

## Compatibility

Markdown content, Tauri commands, Rust Rope sessions, persisted session schema, shortcuts, and file formats are unchanged. The fixed line box slightly reduces heading size and removes extra vertical padding around editable fenced/source panels. Existing per-width widget geometry remains session-local.

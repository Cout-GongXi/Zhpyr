# Tab closing and pending code fences

## Behavior

Document tabs can now be closed down to an empty window. Their localized context menu adds close-right and close-all actions, with one save-all/discard-all/cancel decision for dirty batches. Titlebar actions keep a transparent resting surface and darken only on pointer hover. In WYSIWYG mode an adjacent auto-closed fence remains raw Markdown while its language is typed; Enter creates one empty body line and then mounts the language and copy header.

## Impact

Batch close saves every dirty target before closing any session, so a cancelled or failed save cannot partially close the requested tab set. An empty window receives a blank read-only EditorState rather than retaining the closed document. Pending-fence completion is a normal CodeMirror transaction and remains part of the existing UTF-16/revision stream.

## Verification

Unit coverage checks close scopes, unified dirty decisions, save-before-close atomicity, empty-fence source visibility, language entry, Enter completion, existing rendered code blocks, and titlebar resting/hover/focus styles. TypeScript, Vitest, production build, Rust, and documentation gates are run before delivery.

## Compatibility

Existing Markdown files are not rewritten during load. Non-empty fenced code, Mermaid, source mode, document handoff, session schema v3, and the Rust Rope synchronization protocol remain compatible.

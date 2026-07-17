# Desktop interactions and editor presentation

## Behavior

Zphyr now uses localized application context menus, opens dropped and OS-associated Markdown files in tabs, replaces one pristine untitled tab, and can move a tab into a new editable window without losing dirty content. Clipboard images receive UUID asset names, workspace entries support inline creation/rename and drag moves, and the outline validates Setext headings with the Markdown grammar. The titlebar is 28px with square rounded action buttons, while font, zoom, headings, and reading width respond consistently in source and WYSIWYG modes.

## Impact

Desktop bundles register `.md` and `.markdown` associations and use the Tauri single-instance plugin to forward later open requests. New Rust commands coordinate pending external paths, one-time document handoffs, and workspace moves. Clipboard image reading adds one explicit capability permission. Markdown remains the only editable source and all content changes still flow through CodeMirror transactions and the existing Rope revision protocol.

## Verification

Covered by the TypeScript shell, sidebar, session, theme, source-mode, Atomic editor and workspace suites plus Rust document, asset and workspace tests. The full typecheck, test, build, Cargo, documentation, scroll and Atomic benchmark gates are run before delivery.

## Compatibility

File associations and single-instance forwarding target the supported macOS and Windows desktop bundles. Existing session schema v3 remains compatible. Workspace moves reject collisions and directory cycles instead of overwriting data.

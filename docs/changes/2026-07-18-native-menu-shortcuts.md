# Native menu and Markdown shortcuts

## Behavior

Application shortcuts are captured before CodeMirror defaults, so Command/Ctrl + `/` consistently switches source mode instead of inserting an HTML comment. The sidebar now uses a compact hover-revealed toolbar for file/outline switching, workspace selection, and search, and the Zphyr title sits beside the macOS traffic-light controls.

The workspace directory picker follows the operating system's preferred language. macOS bundles advertise English, Simplified Chinese, and Traditional Chinese localizations so AppKit picker controls no longer fall back to English on a Chinese system.

After a workspace directory is selected successfully, the sidebar switches directly to the Files view so the newly loaded tree is immediately visible. Cancelling the native picker leaves the current sidebar view unchanged.

Only the active Files, Outline, or Search panel is mounted. Large documents therefore do not build a hidden outline tree while another sidebar view is active; serializable view state and workspace directory caches remain preserved.

Zphyr exposes Chinese File, Edit, Paragraph, Format, View, and Theme native menus. The same command registry handles native menu actions and macOS/Windows shortcuts. Commands cover Markdown headings, lists, quotes, tables, code/math blocks, inline formatting, clipboard formats, recent/quick-open files, sidebar document search, and all six themes.

## Impact

Menu actions modify Markdown only through CodeMirror transactions and continue through the existing UTF-16/revision synchronization path. Native menu state follows the focused window, current selection, history, document path, sidebar view, editor mode, recent files, and theme. Session schema v5 adds serializable sidebar-view and recent-file metadata without storing document text.

## Verification

Run `npm run typecheck`, `npm run test:run`, `npm run build`, `cargo test --manifest-path src-tauri/Cargo.toml`, and `npm run docs:check`. On macOS, confirm the system menu bar routes actions only to the focused Zphyr window and updates checkmarks after switching views or themes.

## Compatibility

macOS uses Command/Option shortcuts and the system menu bar. Windows receives Ctrl/Alt equivalents. Schema v1–v4 sessions migrate to v5 with the Files sidebar selected and an empty recent-file list. Markdown remains the only editable source of truth.

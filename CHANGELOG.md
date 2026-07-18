# Changelog

All notable changes to Zphyr are documented here. The project follows Keep a Changelog structure and Semantic Versioning.

## [Unreleased]

## [1.1.0] - 2026-07-18

### Added

- Added focused-window native File/Edit/Paragraph/Format/View/Theme menus, cross-platform shortcuts, Markdown formatting commands, recent/quick-open files, and sidebar document search.
- Added Markdown-aware clipboard copy and paste with `text/markdown` and `text/x-markdown` preservation.
- Added validated, hash-deduplicated TTF/OTF editor-font imports with persistent app-data storage, multi-window registration, deletion, and system-font fallback.
- Added CommonMark inline-code spans inside Atomic table cells.
- Added six purpose-built reading and writing themes: Paper, GitHub Light, Editorial, GitHub Dark, Catppuccin Macchiato, and Midnight Ink.

### Changed

- Selecting a workspace directory now switches the sidebar directly to the Files view.
- Sidebar file/outline switching, workspace selection, and search now use a compact toolbar that appears on sidebar hover; the Zphyr title aligns beside the macOS traffic lights.
- Semantic HTML clipboard payloads now convert to Markdown when the source application omits Markdown MIME types.
- Session schema v5 now persists the active sidebar view and the ten most recent Markdown paths while preserving v1–v4 migration.
- Safe HTML blocks now render in the natural document flow, preserve a restricted inline-style subset, and resolve relative images through the current Markdown asset context.
- Workspace folders now use one controlled single-click load/expand/collapse path with shared in-flight requests, retryable failures, refresh generations, and drag-hover reuse.
- Font and size controls use compact fixed dimensions and imported fonts apply consistently to source, WYSIWYG, tables, headings, and HTML Shadow DOM content.
- Narrow-window sidebar overlays close when the editor content is clicked, and editor windows no longer impose a minimum width.
- Themes now define application/editor/sidebar/overlay hierarchy, four text levels, links and interaction states, H1–H6 rhythm, prose measure, line height, quote/table/code presentation, and Chinese/English font fallbacks. Session schema v4 migrates the previous theme ids without losing documents or settings.
- Workspace folder labels and switcher arrows now share the same controlled expansion state machine, with higher-contrast tree icons in dark themes.

### Fixed

- Inactive sidebar views no longer mount hidden large-document outline trees, keeping the renderer below the release memory ceiling.
- The native workspace directory picker now follows the system language, including Chinese AppKit controls on macOS.
- Command/Ctrl + `/` now reaches Zphyr before CodeMirror's comment binding and reliably toggles source mode.
- WYSIWYG selections now follow actual glyphs across prose and fenced code without painting line-end, paragraph, newline, or hidden-fence rectangles; source mode keeps CodeMirror multi-selection rendering.
- Scaled local images now apply explicit intrinsic dimensions after metadata loading, avoiding WKWebView-specific CSS zoom failures.
- Repeated folder clicks no longer race Naive UI loading callbacks or leave a folder loading without expanding.
- The caret line no longer receives a full-width highlight, and frame-coalesced editor measurement prevents transient blank strips during fast virtualized scrolling.

## [1.0.0] - 2026-07-17

Zphyr 的首个正式版本。当前修订版完成 Atomic Editor 干净迁移、Naive UI 桌面外壳、跨平台文件与会话能力、完整桌面交互、六套主题、表格/代码/图片/数学公式/Mermaid/HTML 所见即所得体验，以及 10–20MiB Markdown 的大文档性能路径。

### Added

- Markdown file associations, single-instance external-open routing, native Markdown drops, and lossless editable tab detachment.
- Inline workspace creation/rename, guarded drag moves, and localized application context menus.
- Tab context actions for closing every tab or only the tabs to the right, with one dirty-batch decision.
- GitHub Actions 正式发布矩阵：macOS Apple Silicon DMG、macOS Intel DMG、Windows x64 NSIS 与 MSI。
- 完整的 v1.0.0 产品 README、跨平台安装说明和发布安全提示。

- Naive UI application shell and feedback services, six selectable light/dark themes, system-font controls, document-only zoom, and a resizable Typora-style settings modal.
- Atomic table alignment toolbar, confirmed 10×10 size picker, table deletion, wrapped fixed-layout cells, and fenced-code language/copy headers.
- Four startup behaviors plus serialized tab-switch/window-blur autosave with untitled recovery drafts.
- Atomic-native image file selection, native/DOM drag-and-drop, clipboard image import, asset context actions, and file operations that follow Markdown undo/redo.
- Repository-owned Atomic Editor 0.6.2 fork with framework-neutral live preview, table editing, local images, image scaling, platform facets, and upstream license metadata.
- Viewport-local inline preview, incremental block-decoration growth, and a real 1/10/20MiB Chromium performance gate.
- Session schema v3 migration from legacy themes, `typora`, `restoreLastSession`, and default-directory settings while preserving tabs and dirty drafts.
- Atomic incremental outline/footnote index, outline sidebar navigation, and WYSIWYG footnote widgets with reference/definition round trips and diagnostics.
- Atomic-native inline/block math, lazy Mermaid diagrams, and sanitized Shadow DOM HTML block previews.
- Repository-wide documentation gate, tracked pre-commit hook, and CI quality workflow.
- Workspace tree, source mode, semantic themes, local asset operations, and document-session foundations.
- Document-session manager with independent CodeMirror state, sync, source anchor, and conflict state.
- Multi-tab application shell, app-data session metadata, atomic Rope drafts, shared native/UI command registry, and first-round settings.
- Real Chrome scroll regression for generated 1 MiB and 20 MiB mixed Markdown fixtures.
- Saved document tabs and workspace files now expose matching Naive UI dropdown actions.

### Changed

- Clipboard images now use UUID asset names and a Tauri clipboard fallback; source/WYSIWYG font and zoom settings share the same variables.
- The titlebar and controls are 28px, action buttons use rounded-square hover surfaces, and the reading column and heading hierarchy are responsive.
- Adjacent empty code fences remain editable through their language token and render only after Enter creates a body line.
- Fenced code now uses CodeMirror's official lazy language registry for 140+ grammars, with per-theme syntax tokens and an additional `.env` alias mapped to the properties grammar.
- Vue interaction controls and context menus now use explicitly imported Naive UI components; Atomic widgets remain framework-neutral DOM owned by the editor kernel.
- Atomic Editor is now the only WYSIWYG core; source mode reconfigures the same `EditorState` and preserves Markdown, selection, and history.
- Table typing patches only the active Markdown row, and table/image transactions share the existing Rope revision pipeline.
- Streamed documents load in lightweight source mode and enable Atomic after the final chunk.
- Outline and footnote positions now follow each tab's immutable Atomic state; normal edits only rescan affected lines and fenced-code markers trigger a safe full-index fallback.
- KaTeX, Mermaid, and DOMPurify are owned by the private Atomic package; rich blocks reveal their Markdown source on activation, enforce renderer size/security limits, and defer block math/Mermaid rendering above 512KiB.
- Vitest is limited to Zphyr's own `tests/**/*.test.ts` suite.
- Workspace trash behavior is injectable in Rust tests and no longer requires Finder.
- Document tabs now share the single top titlebar; sidebar spacing, close controls, active sidebar styling, and status metadata were simplified.
- README now follows the conventional project, installation, usage, contributing, and license structure.
- The new-document action now lives with the icon-only controls at the right side of the titlebar.
- The workspace tree now uses animated folder and Markdown file icons.
- Settings now group visual and startup preferences, including whether to restore documents and which directory the file picker opens first.

### Fixed

- Setext outline candidates are validated by the Markdown grammar, preventing list/thematic-break content from appearing as headings.
- Untitled autosave now asks for a real path first and clearly distinguishes a recovery draft after cancellation.
- Closing the last document now leaves an empty read-only editor instead of immediately recreating an untitled tab; pressed titlebar actions no longer retain a dark background.
- Prevented collapsed macOS tabs from overlapping the traffic-light controls, made document tabs shrink between fixed readability bounds with ellipsized names, and centered the exact current selection when switching source/WYSIWYG mode.
- Centered scaled image previews and kept right-click scaling from leaving only active HTML source; fenced code now uses the document background, a stronger full rounded border, balanced line-leading padding, and protects its hidden language fence from body Backspace.
- Removed the fenced-code left rail, normalized its trailing rhythm to one line, themed body-mounted Atomic image menus in light mode, and restored scaled-image source reveal on click.
- Restored the full-height Naive UI provider chain so the sidebar, titlebar controls, CodeMirror scroll container, and cursor geometry remain anchored to the desktop viewport.
- Native Cut, Copy, Paste, and Select All roles no longer conflict with the app shortcut dispatcher; table cells commit plain-text clipboard edits as Markdown transactions.
- Removed synthetic editor tail padding and request a controlled CodeMirror measure after theme, font, zoom, sidebar, and table-size changes.
- IME composition now freezes Atomic decoration rebuilds and table commits until one post-composition refresh.
- Local images continue to use the canonicalized Rust asset reader without exposing a general file protocol.
- Triple-click selection now stops at the current line end instead of including the next line's first position.
- Guard shared EditorView state with a document identity check so an obsolete callback cannot make one tab display another document.

### Removed

- The complete custom `src/editor/markdown/**` WYSIWYG implementation, Typora CSS/naming, Vue table overlay, widget geometry registry, old viewport parser, and their internal tests.
- Legacy KaTeX/Mermaid/DOMPurify integrations, unused code-language bundles, and all application-layer rich-preview modules. The current renderer dependencies are isolated inside the Atomic fork.

## [0.1.0] - 2026-07-15

- Established the clean Zphyr baseline as a Tauri, Vue, CodeMirror, and Rust Rope Markdown editor.

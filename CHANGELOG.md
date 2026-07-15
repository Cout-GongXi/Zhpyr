# Changelog

All notable changes to Zphyr are documented here. The project follows Keep a Changelog structure while the public API remains pre-1.0.

## [Unreleased]

### Added

- Repository-wide documentation gate, tracked pre-commit hook, and CI quality workflow.
- Workspace tree, source mode, semantic themes, local asset operations, expanded code-language support, and stable full-document Typora decoration architecture.
- Document-session manager foundation with independent CodeMirror state, sync, outline, source anchor, conflict state, and Widget geometry registry.
- Multi-tab application shell, app-data session metadata, atomic Rope drafts, shared native/UI command registry, and first-round settings.
- Real Chrome scroll regression for generated 1 MiB and 20 MiB mixed Markdown fixtures.

### Changed

- Vitest is limited to Zphyr's own `tests/**/*.test.ts` suite.
- Workspace trash behavior is injectable in Rust tests and no longer requires Finder.
- Async block widgets keep fixed outer geometry; measurements no longer dispatch decoration rebuild transactions.
- Document tabs now share the single top titlebar; sidebar spacing, close controls, active sidebar styling, and status metadata were simplified.
- README now follows the conventional project, installation, usage, contributing, and license structure.

### Fixed

- Normalized Typora heading, fenced code, math, table, and HTML source lines to one fixed line box and disabled native browser scroll anchoring to prevent reverse movement while CodeMirror measures offscreen content.

## [0.1.0] - 2026-07-15

- Established the clean Zphyr baseline as a Tauri, Vue, CodeMirror, and Rust Rope Markdown editor.

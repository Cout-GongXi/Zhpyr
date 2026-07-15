# Changelog

All notable changes to Zphyr are documented here. The project follows Keep a Changelog structure while the public API remains pre-1.0.

## [Unreleased]

### Added

- Repository-wide documentation gate, tracked pre-commit hook, and CI quality workflow.
- Workspace tree, source mode, semantic themes, local asset operations, expanded code-language support, and stable full-document Typora decoration architecture.
- Document-session manager foundation with independent CodeMirror state, sync, outline, source anchor, conflict state, and Widget geometry registry.

### Changed

- Vitest is limited to Zphyr's own `tests/**/*.test.ts` suite.
- Workspace trash behavior is injectable in Rust tests and no longer requires Finder.
- Async block widgets keep fixed outer geometry; measurements no longer dispatch decoration rebuild transactions.

## [0.1.0] - 2026-07-15

- Established the clean Zphyr baseline as a Tauri, Vue, CodeMirror, and Rust Rope Markdown editor.

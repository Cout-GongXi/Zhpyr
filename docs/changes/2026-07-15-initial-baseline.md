# Establish the clean Zphyr baseline

## Behavior

The current Tauri/Vue/CodeMirror editor, workspace tree, source mode, themes, Markdown widgets, asset operations, IME guards, and Rust Rope synchronization become the first documented Zphyr baseline. Vitest now scans only `tests/**/*.test.ts`, and workspace deletion tests use an injected filesystem backend instead of the host trash service.

## Impact

Contributors receive a reproducible repository and documentation gate. Runtime trash behavior is unchanged; only Rust tests replace the system backend. The local `milkup-main/` reference, generated output, dependencies, platform metadata, and temporary test artifacts are excluded from Git.

## Verification

- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check:staged`

## Compatibility

The baseline targets macOS and Windows. The package name remains `zphyr`, Markdown remains the single source of truth, and existing document files require no migration.

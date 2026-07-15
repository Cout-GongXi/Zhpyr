# Zphyr contributor rules

These rules apply to the entire repository.

## Non-negotiable architecture

- Keep Tauri, Vue 3, CodeMirror 6, Rust Rope synchronization, and Markdown as the only editable source of truth.
- Vue and Pinia may store serializable UI/session metadata, but never a second copy of document text.
- Preserve IME composition guards and incremental UTF-16/revision synchronization.
- Do not restore scroll positions with pixel `scrollTop`; preserve document positions and CodeMirror state instead.
- `milkup-main/` is a local MIT-licensed product reference only. It must remain ignored and its source must not be copied into Zphyr.

## Required documentation

Every functional change under `src/**`, `src-tauri/src/**`, or a functional dependency/configuration manifest must include a new or updated `docs/changes/*.md` file in the same commit. Each note must contain these headings:

- `## Behavior`
- `## Impact`
- `## Verification`
- `## Compatibility`

Keep `README.md`, `docs/architecture.md`, and `CHANGELOG.md` aligned when public behavior, architecture, setup, or platform support changes.

## Verification

Before handing off a functional change, run the relevant focused tests and, when practical, the full gate:

```bash
npm run typecheck
npm run test:run
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run docs:check
```

Do not weaken or skip tests to make a change pass. Tests must stay inside `tests/**/*.test.ts`.

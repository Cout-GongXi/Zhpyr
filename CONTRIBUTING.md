# Contributing to Zphyr

## Branches and commits

Create focused branches from `main`; automated work uses the `codex/` prefix. Keep commits reviewable and use imperative subjects. Do not mix formatting-only changes with behavior changes.

Install the tracked pre-commit hook after cloning:

```bash
npm run hooks:install
```

The hook checks staged functional changes for a matching `docs/changes/*.md` note. CI performs the same check from the merge-base to `HEAD`.

## Change notes

Copy `docs/changes/TEMPLATE.md` to a descriptive dated filename. Describe observable behavior, affected subsystems or users, exact verification performed, and compatibility or migration impact. One note should describe one coherent functional change.

## Testing

Install dependencies with `npm ci`, then run:

```bash
npm run typecheck
npm run test:run
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run docs:check
```

Vitest tests belong in `tests/**/*.test.ts`. Rust unit tests should use injected filesystem/system backends and must not depend on Finder, Explorer, a desktop session, or the host trash.

## Pull requests

Explain the motivation, implementation boundary, user-visible effect, and validation. Include screenshots for shell/layout changes and measured results for performance-sensitive editor changes. Functional pull requests without a change note cannot merge.

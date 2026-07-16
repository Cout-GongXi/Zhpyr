# Atomic outline and footnotes

## Behavior

Atomic Editor now owns an incremental document index for ATX and Setext
headings, footnote references, and footnote definitions. The sidebar switches
between files and the current document outline. Outline selection moves the
editor selection through an Atomic command. In WYSIWYG mode, inactive footnote
syntax renders as widgets; references jump to definitions and definitions can
return to the originating reference. Missing and duplicate definitions are
visually diagnosed, while moving the caret into a widget reveals the exact
Markdown syntax.

## Impact

The index is a CodeMirror `StateField` inside `packages/atomic-editor`, so every
tab retains its own derived index with its immutable editor state. Vue receives
only a read-only outline snapshot and does not parse or own Markdown. Ordinary
transactions map unaffected entries and rescan changed lines with one line of
context. Fenced and indented code is excluded; changing a fence marker safely
falls back to a full index rebuild.

## Verification

- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check`
- `npm run benchmark:atomic`

Atomic contract tests cover fenced-code exclusion, ATX/Setext headings,
incremental position mapping, duplicate/missing footnotes, exact Markdown
preservation, footnote round-trip navigation, and multi-megabyte local input.

## Compatibility

No Markdown representation, Rust Rope revision, file format, session schema,
or source-mode behavior changes. Existing CommonMark-style `[^label]` and
`[^label]:` text remains the only stored footnote data. macOS and Windows use
the same framework-neutral Atomic implementation.

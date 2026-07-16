# Atomic rich preview

## Behavior

Atomic Editor now parses and renders inline `$…$` math, `$$` block math,
`mermaid` fenced blocks, and general HTML blocks. Moving the caret into a rich
block restores its exact Markdown source; moving away restores the preview.
Source mode keeps every construct raw. KaTeX and Mermaid renderers load only
when a corresponding viewport Widget mounts, and Mermaid is re-rendered for
the active light or dark theme. Documents larger than 512KiB defer block math
and uncached diagrams behind explicit Render/Edit controls; inline math stays
automatic and the full block renderers remain available on demand.

HTML preview is sanitized before insertion and isolated in Shadow DOM. Scripts,
styles, embedded documents, forms, active controls, media elements, dangerous
attributes, data attributes, `srcset`, and unsafe URLs are removed. Safe
external links are delegated to the Atomic platform service instead of WebView
navigation.

## Impact

The new Lezer math grammar, inline Decoration plugin, rich-block StateField,
widgets, sanitizer, renderer queues, theme Facet, and size limits all live in
`packages/atomic-editor`. Vue does not parse or render rich Markdown. Ordinary
document edits rescan only changed lines and overlapping blocks. Inline math is
viewport-local; Mermaid mount work is delayed for 120ms and cancelled when
virtualized away. Repeated source/theme pairs use a bounded 32-entry SVG cache,
and automatic block-math/Mermaid work is disabled for large documents so it
cannot enter the scroll critical path. Oversized math, Mermaid, and HTML inputs stay
editable but do not invoke expensive renderers.

## Verification

- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check`
- `npm run benchmark:atomic`

Atomic contract tests cover exact Markdown preservation, KaTeX rendering,
Mermaid/source activation, source-mode behavior, HTML sanitization, platform
link routing, and multi-megabyte input bounds.

## Compatibility

Markdown remains the only stored format and the Rust Rope UTF-16/revision
protocol is unchanged. Existing `$`/`$$`, Mermaid fences, and HTML blocks do
not require migration. Renderer behavior is shared by macOS and Windows.
Standalone safe HTML images remain owned by the Atomic image module.

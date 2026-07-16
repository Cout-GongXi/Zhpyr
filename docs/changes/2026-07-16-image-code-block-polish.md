# Image and fenced-code polish

## Behavior

- Scaled image previews remain rendered after the context-menu transaction and are centered in the document column.
- Secondary-clicking an image no longer moves the caret into its HTML source before the menu opens; primary-click still reveals the exact source above the preview.
- Fenced code uses the active theme document background, a stronger four-sided rounded border, and balanced leading-derived padding at the first and last code lines.
- Backspace at the start of the first fenced-code body line no longer merges that line into the hidden opening fence. The WYSIWYG language token changes only through the header input.

## Impact

The changes stay inside the repository-owned Atomic Editor presentation and keymap extensions. Markdown remains the only editable source, image scaling remains a standard CodeMirror transaction, and Vue/Pinia receive no document text.

## Verification

- Atomic tests cover the protected code-body boundary, scale serialization, preview persistence, source reveal, and secondary-click selection behavior.
- Theme tests guard the theme-background code surface, first/last content classes, and centered image container.
- The full TypeScript, Vitest, production build, Rust, documentation, and Atomic benchmark gates are run before packaging.

## Compatibility

The behavior applies to macOS and Windows WebViews. Source mode is unchanged and continues to expose the complete opening fence and image HTML for direct editing.

# Image, code block, and tab interactions

## Behavior

- Block images use intrinsic dimensions and a stable `object-fit: contain` box; scale-menu changes update the Markdown source and request a CodeMirror measurement immediately.
- Triple-click selects the current line without including the following newline. Code block language and copy controls stay in the top-left and top-right header positions, and successful copy shows a temporary check icon.
- Tab close icons have no background, the new-document icon is in the titlebar action group, and saved tabs expose the same native file menu as Markdown nodes in the workspace tree.

## Impact

Documents containing portrait or small local images no longer reserve a large 16:9 placeholder after intrinsic metadata arrives. Code selection and copying match the requested editor interaction, while file operations are available without locating the active file again in the tree.

## Verification

- `npm run typecheck`
- Focused Vitest coverage for image geometry and scaling, triple-click selection, code-copy feedback, titlebar structure, and shared workspace menus.
- Browser interaction checks for image layout, code controls, titlebar actions, and tab presentation.
- Full frontend, production-build, documentation, scroll-regression, and Rust gates.

## Compatibility

The Markdown source formats remain compatible: 100% images serialize as Markdown and locked scale values continue to serialize as the existing safe `HtmlImage` syntax. The implementation remains on Tauri, Vue 3, CodeMirror 6, and the Rust Rope sync protocol, with no Electron, ProseMirror, or additional image library dependency.

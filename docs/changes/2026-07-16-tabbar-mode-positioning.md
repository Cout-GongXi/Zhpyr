# Tab bar layout and mode positioning

## Behavior

- Collapsing the sidebar on macOS reserves the native traffic-light area before the first document tab, so the title and close control no longer overlap the window controls.
- Document tabs share the available titlebar width between 88px and 172px. As more tabs open they shrink together, and long document names remain on one line with an ellipsis while the close button keeps its own space.
- Switching between source and WYSIWYG mode reconfigures the active `EditorView` in place and centers the current CodeMirror selection after the layout changes.

## Impact

The tab calculation stores only a measured UI width in the Vue component. Editor mode changes remain configuration-only CodeMirror transactions; Markdown, selection, history, IME guards, and Rust Rope revisions are unchanged.

## Verification

- Application-shell tests guard the macOS titlebar inset, ResizeObserver-based tab sizing, width limits, and ellipsis rules.
- Source-mode and document-session tests verify that the active view is not replaced, the selection offset is preserved, and mode reconfiguration carries the scroll effect.
- Real Chromium checks cover the 78px native-control inset, six-tab dynamic width, twelve-tab minimum width, and selection-centered source/WYSIWYG switching.

## Compatibility

The native-control inset is enabled only for macOS. Dynamic tabs and selection-based mode positioning apply to both macOS and Windows; when the titlebar is narrower than the minimum tab widths, Naive UI retains its built-in horizontal tab navigation.

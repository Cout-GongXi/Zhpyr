import { EditorView } from "@codemirror/view";
import { atomicTransactionOrigin } from "./platform";
import { clipboardHtmlToMarkdown } from "./html-to-markdown";

const MARKDOWN_MIME_TYPES = ["text/markdown", "text/x-markdown"] as const;

function selectedMarkdown(view: EditorView): string | null {
  const ranges = view.state.selection.ranges;
  if (ranges.every((range) => range.empty)) return null;
  return ranges
    .map((range) => view.state.sliceDoc(range.from, range.to))
    .join(view.state.lineBreak);
}

function pastedMarkdown(event: ClipboardEvent): string | null {
  const clipboard = event.clipboardData;
  if (!clipboard) return null;
  const types = Array.from(clipboard.types ?? []);
  if (
    Array.from(clipboard.files ?? []).some((file) => file.type.startsWith("image/")) ||
    types.some((type) => type.startsWith("image/"))
  ) {
    return null;
  }
  for (const type of MARKDOWN_MIME_TYPES) {
    if (!types.includes(type)) continue;
    const markdown = clipboard.getData(type);
    if (markdown) return markdown;
  }
  if (types.includes("text/html")) {
    const markdown = clipboardHtmlToMarkdown(clipboard.getData("text/html"));
    if (markdown) return markdown;
  }
  return null;
}

/** Preserve Markdown-aware clipboard payloads without changing plain-text paste. */
export function markdownClipboard() {
  return EditorView.domEventHandlers({
    copy(event, view) {
      const markdown = selectedMarkdown(view);
      if (markdown === null || !event.clipboardData) return false;
      event.preventDefault();
      event.clipboardData.setData("text/plain", markdown);
      for (const type of MARKDOWN_MIME_TYPES) event.clipboardData.setData(type, markdown);
      return true;
    },
    paste(event, view) {
      if (view.state.readOnly) return false;
      const markdown = pastedMarkdown(event);
      if (markdown === null) return false;
      event.preventDefault();
      view.dispatch({
        ...view.state.replaceSelection(markdown),
        annotations: atomicTransactionOrigin.of("user"),
        userEvent: "input.paste",
        scrollIntoView: true,
      });
      return true;
    },
  });
}

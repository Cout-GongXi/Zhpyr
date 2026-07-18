import type { EditorView } from "@codemirror/view";
import { atomicTransactionOrigin, sanitizeHtmlBlock } from "@zphyr/atomic-editor";
import { marked } from "marked";

export type CopyMode = "plain" | "markdown" | "html-source" | "simplified";

export function selectedMarkdown(view: EditorView): string | null {
  const ranges = view.state.selection.ranges;
  if (ranges.every((range) => range.empty)) return null;
  return ranges.map((range) => view.state.sliceDoc(range.from, range.to)).join(view.state.lineBreak);
}

export function markdownToSafeHtml(markdown: string): string {
  return sanitizeHtmlBlock(marked.parse(markdown, { async: false }) as string);
}

export function markdownToPlainText(markdown: string): string {
  const template = document.createElement("template");
  template.innerHTML = markdownToSafeHtml(markdown);
  return template.content.textContent?.replace(/\n{3,}/g, "\n\n").trim() ?? "";
}

function writeClipboard(data: Record<string, string>): boolean {
  let written = false;
  const listener = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    for (const [type, value] of Object.entries(data)) event.clipboardData.setData(type, value);
    written = true;
  };
  document.addEventListener("copy", listener, { capture: true, once: true });
  const executed = document.execCommand("copy");
  if (!executed) document.removeEventListener("copy", listener, true);
  return executed && written;
}

export function copySelectionAs(view: EditorView, mode: CopyMode): boolean {
  const markdown = selectedMarkdown(view);
  if (markdown === null) return false;
  const html = markdownToSafeHtml(markdown);
  const plain = markdownToPlainText(markdown);
  if (mode === "plain") return writeClipboard({ "text/plain": plain });
  if (mode === "html-source") return writeClipboard({ "text/plain": html });
  if (mode === "simplified") return writeClipboard({ "text/plain": plain, "text/html": html, "text/markdown": markdown, "text/x-markdown": markdown });
  return writeClipboard({ "text/plain": markdown, "text/markdown": markdown, "text/x-markdown": markdown });
}

export async function pastePlainText(view: EditorView): Promise<boolean> {
  if (view.state.readOnly || view.composing) return false;
  let text = "";
  if ("__TAURI_INTERNALS__" in window) {
    const { readText } = await import("@tauri-apps/plugin-clipboard-manager");
    text = await readText();
  } else {
    text = await navigator.clipboard.readText();
  }
  view.dispatch({
    ...view.state.replaceSelection(text),
    annotations: atomicTransactionOrigin.of("user"),
    userEvent: "input.paste",
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

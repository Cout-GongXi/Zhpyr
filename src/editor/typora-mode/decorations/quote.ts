import { Decoration, type EditorView } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import type { DecorationRanges } from "./shared";

export function collectQuoteDecorations(
  node: SyntaxNodeRef,
  view: EditorView,
  activeRanges: readonly SourceRange[],
  decorations: DecorationRanges,
): void {
  if (node.name !== "QuoteMark") return;
  const blockquote = node.node.parent;
  if (!blockquote || blockquote.name !== "Blockquote") return;

  const line = view.state.doc.lineAt(node.from);
  decorations.push(
    Decoration.line({ class: "cm-md-quote-line" }).range(line.from),
  );

  const active = rangeIsActive(blockquote.from, blockquote.to, activeRanges);
  decorations.push(
    Decoration.mark({
      class: active ? "cm-md-quote-marker-source" : "cm-md-quote-marker-hidden",
    }).range(node.from, node.to),
  );
}

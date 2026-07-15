import { Decoration, type EditorView } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import { hiddenMarker, type DecorationRanges } from "./shared";

export function collectLinkDecorations(
  node: SyntaxNodeRef,
  view: EditorView,
  activeRanges: readonly SourceRange[],
  decorations: DecorationRanges,
): void {
  if (node.name !== "Link") return;

  decorations.push(
    Decoration.mark({ class: "cm-md-link" }).range(node.from, node.to),
  );

  if (rangeIsActive(node.from, node.to, activeRanges)) return;

  const source = view.state.doc.sliceString(node.from, node.to);
  if (!source.startsWith("[")) return;

  const destinationStart = source.indexOf("](");
  if (destinationStart < 1 || !source.endsWith(")")) return;

  decorations.push(hiddenMarker.range(node.from, node.from + 1));
  decorations.push(
    hiddenMarker.range(node.from + destinationStart, node.to),
  );
}

import { Decoration } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import { hiddenMarker, type DecorationRanges } from "./shared";

const STYLE_CLASSES: Record<string, string> = {
  Emphasis: "cm-md-emphasis",
  StrongEmphasis: "cm-md-strong",
  Strikethrough: "cm-md-strikethrough",
};

export function collectEmphasisDecorations(
  node: SyntaxNodeRef,
  activeRanges: readonly SourceRange[],
  decorations: DecorationRanges,
): void {
  const styleClass = STYLE_CLASSES[node.name];
  if (styleClass) {
    decorations.push(Decoration.mark({ class: styleClass }).range(node.from, node.to));
    return;
  }

  if (node.name !== "EmphasisMark" && node.name !== "StrikethroughMark") return;
  const parent = node.node.parent;
  if (!parent || !STYLE_CLASSES[parent.name]) return;
  if (!rangeIsActive(parent.from, parent.to, activeRanges)) {
    decorations.push(hiddenMarker.range(node.from, node.to));
  }
}

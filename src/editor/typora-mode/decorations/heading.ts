import { Decoration } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import { hiddenMarker, type DecorationRanges } from "./shared";

const HEADING_PATTERN = /^(?:ATX|Setext)Heading([1-6])$/;

export function collectHeadingDecorations(
  node: SyntaxNodeRef,
  activeRanges: readonly SourceRange[],
  decorations: DecorationRanges,
): void {
  const match = HEADING_PATTERN.exec(node.name);
  if (match) {
    decorations.push(
      Decoration.mark({ class: `cm-md-heading cm-md-heading-${match[1]}` }).range(
        node.from,
        node.to,
      ),
    );
    return;
  }

  if (node.name !== "HeaderMark") return;
  const parent = node.node.parent;
  if (!parent || !HEADING_PATTERN.test(parent.name)) return;
  if (!rangeIsActive(parent.from, parent.to, activeRanges)) {
    decorations.push(hiddenMarker.range(node.from, node.to));
  }
}

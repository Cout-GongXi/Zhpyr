import { Decoration, type EditorView } from "@codemirror/view";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import { editorThemeIdFacet } from "../../theme";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import { MathWidget } from "../widgets/math";
import { editorWidthBucket, widgetGeometryRegistryFacet } from "../widgets/height-cache";
import {
  pushReplaceDecoration,
  pushReplacementRange,
  type DecorationRanges,
  type TyporaDecorationRanges,
} from "./shared";

export function collectMathDecorations(
  node: SyntaxNodeRef,
  view: EditorView,
  activeRanges: readonly SourceRange[],
  decorations: TyporaDecorationRanges,
): void {
  if (node.name !== "InlineMath" && node.name !== "BlockMath") return;
  const displayMode = node.name === "BlockMath";

  if (rangeIsActive(node.from, node.to, activeRanges)) {
    pushReplacementRange(decorations, "math", node.from, node.to);
    decorations.display.push(
      Decoration.mark({
        class: displayMode ? "cm-md-math-source-block" : "cm-md-math-source-inline",
      }).range(node.from, node.to),
    );
    if (displayMode) {
      decorateBlockMathLines(node.node, view, decorations.display);
      decorations.display.push(
        Decoration.widget({
          block: true,
          side: 1,
          widget: new MathWidget(
            mathExpression(node.node, view),
            true,
            node.node.getChild("MathText")?.from ?? node.from + 2,
            true,
            view.state.facet(editorThemeIdFacet),
            editorWidthBucket(view),
            node.from,
            node.to,
            view.state.facet(widgetGeometryRegistryFacet),
          ),
        }).range(node.to),
      );
    }
    return;
  }

  const expression = mathExpression(node.node, view);
  const firstText = node.node.getChild("MathText");
  pushReplaceDecoration(
    decorations,
    "math",
    node.from,
    node.to,
    {
      block: displayMode,
      inclusive: false,
      widget: new MathWidget(
        expression,
        displayMode,
        firstText?.from ?? node.from + (displayMode ? 2 : 1),
        false,
        view.state.facet(editorThemeIdFacet),
        editorWidthBucket(view),
        node.from,
        node.to,
        view.state.facet(widgetGeometryRegistryFacet),
      ),
    },
  );
}

function decorateBlockMathLines(
  node: SyntaxNode,
  view: EditorView,
  decorations: DecorationRanges,
): void {
  const first = view.state.doc.lineAt(node.from).number;
  const last = view.state.doc.lineAt(node.to).number;
  for (let lineNumber = first; lineNumber <= last; lineNumber += 1) {
    const line = view.state.doc.line(lineNumber);
    decorations.push(
      Decoration.line({
        class: `cm-md-math-editor-line${
          lineNumber === first ? " cm-md-math-editor-line-first" : ""
        }${lineNumber === last ? " cm-md-math-editor-line-last" : ""}`,
      }).range(line.from),
    );
  }
}

function mathExpression(node: SyntaxNode, view: EditorView): string {
  const pieces: string[] = [];
  const cursor = node.cursor();
  if (cursor.firstChild()) {
    do {
      if (cursor.name === "MathText") {
        pieces.push(view.state.doc.sliceString(cursor.from, cursor.to));
      }
    } while (cursor.nextSibling());
  }
  return pieces.join(node.name === "BlockMath" ? "\n" : "");
}

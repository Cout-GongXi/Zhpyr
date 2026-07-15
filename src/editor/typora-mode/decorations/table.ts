import { Decoration, type EditorView } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { editorThemeIdFacet } from "../../theme";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import { activeTableCellAt, TableWidget } from "../widgets/table";
import { editorWidthBucket, widgetGeometryRegistryFacet } from "../widgets/height-cache";
import {
  pushReplaceDecoration,
  pushReplacementRange,
  type DecorationRanges,
  type TyporaDecorationRanges,
} from "./shared";

export function collectTableDecorations(
  node: SyntaxNodeRef,
  view: EditorView,
  activeRanges: readonly SourceRange[],
  decorations: TyporaDecorationRanges,
): void {
  if (node.name !== "Table") return;
  if (rangeIsActive(node.from, node.to, activeRanges)) {
    pushReplacementRange(decorations, "table", node.from, node.to);
    decorateTableSourceLines(node, view, decorations.display);
    return;
  }
  pushReplaceDecoration(
    decorations,
    "table",
    node.from,
    node.to,
    {
      block: true,
      widget: new TableWidget(
        view.state.doc.sliceString(node.from, node.to),
        node.from,
        node.to,
        view.state.facet(editorThemeIdFacet),
        activeTableCellAt(view.state, node.from),
        editorWidthBucket(view),
        view.state.facet(widgetGeometryRegistryFacet),
      ),
    },
  );
}

function decorateTableSourceLines(
  node: SyntaxNodeRef,
  view: EditorView,
  decorations: DecorationRanges,
): void {
  const first = view.state.doc.lineAt(node.from).number;
  const last = view.state.doc.lineAt(node.to).number;
  for (let lineNumber = first; lineNumber <= last; lineNumber += 1) {
    const line = view.state.doc.line(lineNumber);
    decorations.push(
      Decoration.line({
        class: `cm-md-table-source-line${
          lineNumber === first ? " cm-md-table-source-line-first" : ""
        }${lineNumber === last ? " cm-md-table-source-line-last" : ""}`,
      }).range(line.from),
    );
  }
}

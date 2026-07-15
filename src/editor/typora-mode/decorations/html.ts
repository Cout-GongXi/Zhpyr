import { Decoration, type EditorView } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { editorThemeIdFacet } from "../../theme";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import { HtmlBlockWidget } from "../widgets/html";
import { editorWidthBucket, widgetGeometryRegistryFacet } from "../widgets/height-cache";
import {
  pushReplaceDecoration,
  pushReplacementRange,
  type TyporaDecorationRanges,
} from "./shared";

export function collectHtmlDecorations(
  node: SyntaxNodeRef,
  view: EditorView,
  activeRanges: readonly SourceRange[],
  decorations: TyporaDecorationRanges,
): void {
  if (node.name !== "HTMLBlock") return;
  if (rangeIsActive(node.from, node.to, activeRanges)) {
    pushReplacementRange(decorations, "html", node.from, node.to);
    const first = view.state.doc.lineAt(node.from).number;
    const last = view.state.doc.lineAt(node.to).number;
    for (let lineNumber = first; lineNumber <= last; lineNumber += 1) {
      const line = view.state.doc.line(lineNumber);
      decorations.display.push(
        Decoration.line({
          class: `cm-md-html-source-line${
            lineNumber === first ? " cm-md-html-source-line-first" : ""
          }${lineNumber === last ? " cm-md-html-source-line-last" : ""}`,
        }).range(line.from),
      );
    }
    return;
  }
  pushReplaceDecoration(
    decorations,
    "html",
    node.from,
    node.to,
    {
      block: true,
      widget: new HtmlBlockWidget(
        view.state.doc.sliceString(node.from, node.to),
        node.from,
        view.state.facet(editorThemeIdFacet),
        editorWidthBucket(view),
        node.to,
        view.state.facet(widgetGeometryRegistryFacet),
      ),
    },
  );
}

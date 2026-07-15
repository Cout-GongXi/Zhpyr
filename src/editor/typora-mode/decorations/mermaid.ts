import { Decoration, type EditorView } from "@codemirror/view";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import { editorThemeIdFacet } from "../../theme";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import { MermaidWidget } from "../widgets/mermaid";
import { editorWidthBucket, widgetGeometryRegistryFacet } from "../widgets/height-cache";
import {
  pushReplaceDecoration,
  pushReplacementRange,
  type TyporaDecorationRanges,
} from "./shared";

export function collectMermaidDecorations(
  node: SyntaxNodeRef,
  view: EditorView,
  activeRanges: readonly SourceRange[],
  decorations: TyporaDecorationRanges,
): void {
  if (node.name !== "FencedCode" || !isMermaidFence(node.node, view)) return;
  if (rangeIsActive(node.from, node.to, activeRanges)) {
    pushReplacementRange(decorations, "mermaid", node.from, node.to);
    return;
  }
  const code = fencedCodeText(node.node, view);
  pushReplaceDecoration(
    decorations,
    "mermaid",
    node.from,
    node.to,
    {
      block: true,
      widget: new MermaidWidget(
        code.source,
        code.from,
        view.state.facet(editorThemeIdFacet),
        editorWidthBucket(view),
        node.from,
        node.to,
        view.state.facet(widgetGeometryRegistryFacet),
      ),
    },
  );
}

export function isMermaidFence(node: SyntaxNode, view: EditorView): boolean {
  const info = node.getChild("CodeInfo");
  if (!info) return false;
  return view.state.doc.sliceString(info.from, info.to).trim().toLowerCase() === "mermaid";
}

function fencedCodeText(node: SyntaxNode, view: EditorView): { from: number; to: number; source: string } {
  let from = node.from;
  let to = node.to;
  const pieces: string[] = [];
  const cursor = node.cursor();
  if (cursor.firstChild()) {
    do {
      if (cursor.name === "CodeText") {
        from = Math.min(from, cursor.from);
        to = Math.max(to, cursor.to);
        pieces.push(view.state.doc.sliceString(cursor.from, cursor.to));
      }
    } while (cursor.nextSibling());
  }
  return { from, to, source: pieces.join("\n") };
}

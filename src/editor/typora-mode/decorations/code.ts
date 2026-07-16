import { Decoration, type EditorView } from "@codemirror/view";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import { hiddenMarker, type DecorationRanges } from "./shared";
import { isMermaidFence } from "./mermaid";
import { CodeBlockControlsWidget } from "../widgets/code";

export function collectCodeDecorations(
  node: SyntaxNodeRef,
  view: EditorView,
  activeRanges: readonly SourceRange[],
  viewport: readonly SourceRange[],
  decorations: DecorationRanges,
): void {
  if (node.name === "InlineCode") {
    decorations.push(
      Decoration.mark({ class: "cm-md-inline-code" }).range(node.from, node.to),
    );
    return;
  }

  if (node.name === "CodeMark" && node.node.parent?.name === "InlineCode") {
    const parent = node.node.parent;
    if (!rangeIsActive(parent.from, parent.to, activeRanges)) {
      decorations.push(hiddenMarker.range(node.from, node.to));
    }
    return;
  }

  if (node.name !== "FencedCode") return;
  if (isMermaidFence(node.node, view) && !rangeIsActive(node.from, node.to, activeRanges)) {
    return;
  }
  decorateEditableFence(
    node.node,
    view,
    viewport,
    decorations,
    rangeIsActive(node.from, node.to, activeRanges),
  );
}

function decorateEditableFence(
  node: SyntaxNode,
  view: EditorView,
  viewport: readonly SourceRange[],
  decorations: DecorationRanges,
  active: boolean,
): void {
  const doc = view.state.doc;
  const openingLine = doc.lineAt(node.from);
  const codeInfo = node.getChild("CodeInfo");
  const language = codeInfo
    ? doc.sliceString(codeInfo.from, codeInfo.to).trim()
    : "";
  const closingMark = closingFenceMark(node, openingLine.number, view);
  const closingLine = closingMark ? doc.lineAt(closingMark.from) : null;
  const lastBodyLineNumber = closingLine
    ? closingLine.number - 1
    : doc.lineAt(node.to).number;
  const firstBodyLineNumber = openingLine.number + 1;
  const openingMark = node.getChild("CodeMark");
  const bodyFrom = firstBodyLineNumber <= doc.lines ? doc.line(firstBodyLineNumber).from : openingLine.to;
  const bodyTo = lastBodyLineNumber >= firstBodyLineNumber
    ? doc.line(lastBodyLineNumber).to
    : bodyFrom;

  decorations.push(
    Decoration.widget({
      side: -1,
      widget: new CodeBlockControlsWidget(
        {
          fenceFrom: node.from,
          fenceTo: node.to,
          bodyFrom,
          bodyTo,
          infoFrom: codeInfo?.from ?? null,
          infoTo: codeInfo?.to ?? null,
          infoInsertAt: openingMark?.to ?? openingLine.from + 3,
        },
        language,
        active,
      ),
    }).range(openingLine.from),
  );

  decorations.push(
    Decoration.line({
      class: "cm-md-code-fence-line cm-md-code-fence-line-open",
    }).range(openingLine.from),
  );
  if (openingLine.from < openingLine.to) {
    decorations.push(hiddenMarker.range(openingLine.from, openingLine.to));
  }

  if (closingLine && closingMark) {
    decorations.push(
      Decoration.line({
        class: "cm-md-code-fence-line cm-md-code-fence-line-close",
      }).range(closingLine.from),
    );
    decorations.push(hiddenMarker.range(closingMark.from, closingLine.to));
  }

  if (firstBodyLineNumber > lastBodyLineNumber) return;
  const decoratedLines = new Set<number>();

  for (const range of viewport) {
    if (range.to < bodyFrom || range.from > bodyTo) continue;
    const from = Math.max(bodyFrom, range.from);
    const to = Math.min(bodyTo, range.to);
    let lineNumber = doc.lineAt(from).number;
    const toLineNumber = doc.lineAt(to).number;

    for (; lineNumber <= toLineNumber; lineNumber += 1) {
      if (
        lineNumber < firstBodyLineNumber ||
        lineNumber > lastBodyLineNumber ||
        decoratedLines.has(lineNumber)
      ) {
        continue;
      }
      decoratedLines.add(lineNumber);
      const line = doc.line(lineNumber);
      const classes = ["cm-md-code-line"];
      if (lineNumber === firstBodyLineNumber) classes.push("cm-md-code-line-first");
      if (lineNumber === lastBodyLineNumber) classes.push("cm-md-code-line-last");
      decorations.push(
        Decoration.line({
          class: classes.join(" "),
          attributes:
            lineNumber === firstBodyLineNumber && language
              ? { "data-code-language": language }
              : undefined,
        }).range(line.from),
      );
    }
  }
}

function closingFenceMark(
  node: SyntaxNode,
  openingLineNumber: number,
  view: EditorView,
): SyntaxNode | null {
  let result: SyntaxNode | null = null;
  const cursor = node.cursor();
  if (!cursor.firstChild()) return null;
  do {
    if (
      cursor.name === "CodeMark" &&
      view.state.doc.lineAt(cursor.from).number > openingLineNumber
    ) {
      result = cursor.node;
    }
  } while (cursor.nextSibling());
  return result;
}

import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import type { SyntaxNode, SyntaxNodeRef, Tree } from "@lezer/common";
import type { SourceRange } from "./active-range";

const DEFAULT_OVERSCAN = 2_000;

export function viewportRanges(
  view: EditorView,
  overscan = DEFAULT_OVERSCAN,
): SourceRange[] {
  const length = view.state.doc.length;
  return mergeViewportRanges(
    view.visibleRanges.map(({ from, to }) => ({
      from: Math.max(0, from - overscan),
      to: Math.min(length, to + overscan),
    })),
  );
}

export function iterateSyntaxInRanges(
  state: EditorState,
  ranges: readonly SourceRange[],
  enter: (node: SyntaxNodeRef) => void,
  tree: Tree = syntaxTree(state),
): void {
  for (const range of ranges) {
    tree.iterate({ from: range.from, to: range.to, enter });
  }
}

export function changedSyntaxRanges(update: ViewUpdate): SourceRange[] {
  if (!update.docChanged) return [];
  const ranges: SourceRange[] = [];
  const doc = update.state.doc;
  const tree = syntaxTree(update.state);

  update.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    const firstLine = doc.lineAt(fromB);
    const lastLine = doc.lineAt(toB);
    const contextFrom = doc.line(Math.max(1, firstLine.number - 1)).from;
    const contextTo = doc.line(
      Math.min(doc.lines, lastLine.number + 1),
    ).to;
    const blockRanges = [
      topLevelRangeAt(tree.resolveInner(contextFrom, 1)),
      topLevelRangeAt(tree.resolveInner(contextTo, -1)),
    ].filter((range): range is SourceRange => range !== null);

    ranges.push(
      blockRanges.length
        ? {
            from: Math.min(contextFrom, ...blockRanges.map((range) => range.from)),
            to: Math.max(contextTo, ...blockRanges.map((range) => range.to)),
          }
        : { from: contextFrom, to: contextTo },
    );
  });

  return mergeViewportRanges(ranges);
}

function topLevelRangeAt(node: SyntaxNode): SourceRange | null {
  let current: SyntaxNode | null = node;
  while (current?.parent?.parent) current = current.parent;
  return current?.parent ? { from: current.from, to: current.to } : null;
}

export function mergeViewportRanges(ranges: SourceRange[]): SourceRange[] {
  if (ranges.length < 2) return ranges;
  const sorted = [...ranges].sort((a, b) => a.from - b.from);
  const merged: SourceRange[] = [{ ...sorted[0] }];

  for (const range of sorted.slice(1)) {
    const previous = merged[merged.length - 1];
    if (range.from <= previous.to) {
      previous.to = Math.max(previous.to, range.to);
    } else {
      merged.push({ ...range });
    }
  }

  return merged;
}

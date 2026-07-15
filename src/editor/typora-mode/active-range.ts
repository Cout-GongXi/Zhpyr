import {
  RangeSet,
  StateEffect,
  type ChangeDesc,
  type EditorState,
} from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { Tree } from "@lezer/common";
import type { ReplacementRange } from "./decorations/shared";

export interface SourceRange {
  from: number;
  to: number;
}

export const forceActiveRangesEffect = StateEffect.define<readonly SourceRange[]>({
  map(ranges, changes) {
    return ranges.flatMap((range) => {
      const from = changes.mapPos(range.from, 1);
      const to = changes.mapPos(range.to, -1);
      return from <= to ? [{ from, to }] : [];
    });
  },
});

const REVEALABLE_NODE_NAMES = new Set([
  "ATXHeading1",
  "ATXHeading2",
  "ATXHeading3",
  "ATXHeading4",
  "ATXHeading5",
  "ATXHeading6",
  "SetextHeading1",
  "SetextHeading2",
  "Emphasis",
  "StrongEmphasis",
  "Strikethrough",
  "Link",
  "ListItem",
  "Task",
  "Blockquote",
  "InlineCode",
  "FencedCode",
  "Image",
  "HtmlImage",
  "ImageAttributes",
  "InlineMath",
  "BlockMath",
  "Table",
  "HTMLBlock",
]);

export function collectActiveRanges(
  state: EditorState,
  replacementRanges: RangeSet<ReplacementRange> = RangeSet.empty,
): SourceRange[] {
  const tree = syntaxTree(state);
  const ranges: SourceRange[] = [];

  for (const selection of state.selection.ranges) {
    collectOwnersAt(tree, selection.anchor, ranges);
    if (!selection.empty) {
      collectOwnersAt(tree, selection.head, ranges);
    }

    if (
      !selection.empty &&
      state.doc.lineAt(selection.from).number !==
        state.doc.lineAt(selection.to).number
    ) {
      replacementRanges.between(selection.from, selection.to, (from, to) => {
        if (from < selection.to && to > selection.from) {
          ranges.push({ from, to });
        }
      });
    }
  }

  return mergeRanges(ranges);
}

export function mergeActiveRanges(
  ranges: readonly SourceRange[],
): SourceRange[] {
  return mergeRanges([...ranges]);
}

export function mapSourceRanges(
  ranges: readonly SourceRange[],
  changes: ChangeDesc,
): SourceRange[] {
  return mergeRanges(
    ranges.flatMap((range) => {
      const from = changes.mapPos(range.from, 1);
      const to = changes.mapPos(range.to, -1);
      return from <= to ? [{ from, to }] : [];
    }),
  );
}

export function collectSourceRangesAt(
  state: EditorState,
  position: number,
): SourceRange[] {
  const ranges: SourceRange[] = [];
  collectOwnersAt(syntaxTree(state), position, ranges);
  return mergeRanges(ranges);
}

export function activeRangeKey(ranges: readonly SourceRange[]): string {
  return ranges.map((range) => `${range.from}:${range.to}`).join(",");
}

export function rangeIsActive(
  from: number,
  to: number,
  activeRanges: readonly SourceRange[],
): boolean {
  return activeRanges.some((range) => range.from <= to && range.to >= from);
}

function mergeRanges(ranges: SourceRange[]): SourceRange[] {
  if (ranges.length < 2) return ranges;

  const sorted = [...ranges].sort((a, b) => a.from - b.from || a.to - b.to);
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

function collectOwnersAt(
  tree: Tree,
  position: number,
  ranges: SourceRange[],
): void {
  for (const bias of [-1, 1]) {
    let node = tree.resolveInner(position, bias);
    while (node) {
      if (REVEALABLE_NODE_NAMES.has(node.name)) {
        ranges.push({ from: node.from, to: node.to });
      }
      node = node.parent;
    }
  }
}

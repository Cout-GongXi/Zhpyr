import { Decoration, type DecorationSet, type EditorView } from "@codemirror/view";
import { RangeSet, RangeValue, type Range } from "@codemirror/state";

export type DecorationRanges = Range<Decoration>[];
export type ReplacementKind = "image" | "math" | "table" | "html" | "mermaid";

export class ReplacementRange extends RangeValue {
  constructor(readonly kind: ReplacementKind) {
    super();
  }

  eq(other: RangeValue): boolean {
    return other instanceof ReplacementRange && other.kind === this.kind;
  }
}

export interface TyporaDecorationRanges {
  display: DecorationRanges;
  atomic: DecorationRanges;
  replacementRanges: Range<ReplacementRange>[];
}

export function createTyporaDecorationRanges(): TyporaDecorationRanges {
  return {
    display: [],
    atomic: [],
    replacementRanges: [],
  };
}

export function pushReplaceDecoration(
  ranges: TyporaDecorationRanges,
  kind: ReplacementKind,
  from: number,
  to: number,
  spec: Parameters<typeof Decoration.replace>[0],
): void {
  const replacement = Decoration.replace(spec).range(from, to);
  ranges.display.push(replacement);
  ranges.atomic.push(replacement);
  pushReplacementRange(ranges, kind, from, to);
}

export function pushReplacementRange(
  ranges: TyporaDecorationRanges,
  kind: ReplacementKind,
  from: number,
  to: number,
): void {
  ranges.replacementRanges.push(new ReplacementRange(kind).range(from, to));
}

export const hiddenMarker = Decoration.mark({ class: "cm-md-marker-hidden" });

export function buildDecorationSet(
  ranges: DecorationRanges,
  view: EditorView,
): DecorationSet {
  return Decoration.set(
    validRanges(ranges, view),
    true,
  );
}

export function buildReplacementRangeSet(
  ranges: Range<ReplacementRange>[],
  view: EditorView,
): RangeSet<ReplacementRange> {
  return RangeSet.of(validRanges(ranges, view), true);
}

function validRanges<T extends RangeValue>(
  ranges: Range<T>[],
  view: EditorView,
): Range<T>[] {
  return ranges.filter(
    (range) => range.from >= 0 && range.to <= view.state.doc.length,
  );
}

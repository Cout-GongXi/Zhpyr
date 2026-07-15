import {
  EditorSelection,
  Facet,
  type StateEffect,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  collectSourceRangesAt,
  forceActiveRangesEffect,
  type SourceRange,
} from "../active-range";

type SourceRevealRefresh = (
  view: EditorView,
  ranges: readonly SourceRange[],
) => readonly StateEffect<unknown>[];

export const sourceRevealRefreshFacet = Facet.define<SourceRevealRefresh>();

export function selectAndRevealSource(
  view: EditorView,
  position: number,
): boolean {
  if (
    view.composing ||
    !Number.isInteger(position) ||
    position < 0 ||
    position > view.state.doc.length
  ) {
    return false;
  }

  const sourceRanges = collectSourceRangesAt(view.state, position);
  if (sourceRanges.length === 0) return false;
  const refreshEffects = view.state
    .facet(sourceRevealRefreshFacet)
    .flatMap((createEffect) => createEffect(view, sourceRanges));
  if (refreshEffects.length === 0) return false;

  view.dispatch({
    selection: EditorSelection.cursor(position),
    effects: [forceActiveRangesEffect.of(sourceRanges), ...refreshEffects],
    scrollIntoView: true,
    userEvent: "select.pointer",
  });
  return true;
}

export function handleSourceWidgetPointer(
  event: MouseEvent,
  view: EditorView,
): boolean {
  if (event.button !== 0 || view.composing) return false;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const widget = target.closest<HTMLElement>("[data-md-source-position]");
  if (!widget) return false;

  const position = Number(widget.dataset.mdSourcePosition);
  if (!Number.isInteger(position)) return false;

  event.preventDefault();
  if (!selectAndRevealSource(view, position)) return false;
  view.focus();
  return true;
}

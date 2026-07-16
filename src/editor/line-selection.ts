import { EditorSelection } from "@codemirror/state";
import {
  EditorView,
  type MouseSelectionStyle,
  type ViewUpdate,
} from "@codemirror/view";

/** Select complete visual lines without including the following line break. */
export function lineOnlyTripleClick(
  view: EditorView,
  event: MouseEvent,
): MouseSelectionStyle | null {
  if (event.detail !== 3 || event.button !== 0) return null;
  let start = view.posAtCoords(event);
  if (start === null) return null;
  let startSelection = view.state.selection;

  return {
    get(currentEvent, extend, multiple) {
      const head = view.posAtCoords(currentEvent);
      if (head === null || start === null) return startSelection;
      const anchor = extend ? startSelection.main.anchor : start;
      const anchorLine = view.state.doc.lineAt(anchor);
      const headLine = view.state.doc.lineAt(head);
      const range = head >= anchor
        ? EditorSelection.range(anchorLine.from, headLine.to)
        : EditorSelection.range(anchorLine.to, headLine.from);
      return multiple
        ? startSelection.addRange(range)
        : EditorSelection.create([range]);
    },
    update(update: ViewUpdate) {
      if (start !== null) start = update.changes.mapPos(start);
      startSelection = startSelection.map(update.changes);
    },
  };
}

export const lineOnlyTripleClickExtension =
  EditorView.mouseSelectionStyle.of(lineOnlyTripleClick);

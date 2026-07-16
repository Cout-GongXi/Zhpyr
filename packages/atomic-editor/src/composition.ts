import { StateEffect, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** Signals a single post-composition decoration refresh. */
export const atomicCompositionEnded = StateEffect.define<null>();

/**
 * Keeps structural preview work out of an active native composition session.
 * The browser owns the composing DOM until compositionend; one microtask
 * transaction then lets Atomic rebuild from the committed Markdown.
 */
export function atomicCompositionGuard(): Extension {
  return EditorView.domEventHandlers({
    compositionend(_event, view) {
      queueMicrotask(() => {
        try {
          view.dispatch({ effects: atomicCompositionEnded.of(null) });
        } catch {
          // The view may have been destroyed before the microtask runs.
        }
      });
      return false;
    },
  });
}

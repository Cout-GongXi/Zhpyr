import type { EditorView } from "@codemirror/view";

const composingViews = new WeakSet<EditorView>();
const deferredWidgetUpdates = new WeakMap<EditorView, Set<() => void>>();

export class CompositionGuard {
  private composing = false;

  start(): void {
    this.composing = true;
  }

  update(): void {
    this.composing = true;
  }

  end(): boolean {
    const wasComposing = this.composing;
    this.composing = false;
    return wasComposing;
  }

  isActive(browserComposing = false): boolean {
    return this.composing || browserComposing;
  }
}

export function beginViewComposition(view: EditorView): void {
  composingViews.add(view);
}

export function endViewComposition(view: EditorView): void {
  composingViews.delete(view);
  queueMicrotask(() => flushDeferredWidgetUpdates(view));
}

export function runOrDeferWidgetUpdate(
  view: EditorView,
  update: () => void,
): void {
  if (!isViewComposing(view)) {
    update();
    return;
  }

  let pending = deferredWidgetUpdates.get(view);
  if (!pending) {
    pending = new Set();
    deferredWidgetUpdates.set(view, pending);
  }
  pending.add(update);
}

export function clearViewComposition(view: EditorView): void {
  composingViews.delete(view);
  deferredWidgetUpdates.delete(view);
}

function isViewComposing(view: EditorView): boolean {
  return composingViews.has(view) || view.composing;
}

function flushDeferredWidgetUpdates(view: EditorView): void {
  if (view.destroyed) {
    clearViewComposition(view);
    return;
  }
  if (isViewComposing(view)) return;

  const pending = deferredWidgetUpdates.get(view);
  if (!pending) return;
  deferredWidgetUpdates.delete(view);
  for (const update of pending) update();
}

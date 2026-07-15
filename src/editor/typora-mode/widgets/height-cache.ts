import { StateEffect, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { runOrDeferWidgetUpdate } from "../composition-guard";

const MAX_CACHED_HEIGHTS = 256;
const heightCache = new Map<string, number>();

export interface MeasuredWidgetRange {
  from: number;
  to: number;
}

export const measuredWidgetHeightChanged = StateEffect.define<MeasuredWidgetRange>({
  map(value, changes) {
    return {
      from: changes.mapPos(value.from, 1),
      to: changes.mapPos(value.to, -1),
    };
  },
});

export function currentWidgetThemeKey(): string {
  return document.documentElement.dataset.theme ?? "default";
}

export function widgetHeightKey(
  kind: string,
  source: string,
  theme = currentWidgetThemeKey(),
  widthBucket = 0,
): string {
  return `${kind}\0${theme}\0${widthBucket}\0${source}`;
}

export function editorWidthBucket(view: EditorView): number {
  const width = view.contentDOM.clientWidth || view.dom.clientWidth;
  return Math.max(0, Math.round(width / 16) * 16);
}

export function cachedWidgetHeight(key: string, fallback: number): number {
  const cached = heightCache.get(key);
  if (cached === undefined) return fallback;
  heightCache.delete(key);
  heightCache.set(key, cached);
  return cached;
}

export function cacheWidgetHeight(key: string, height: number): boolean {
  if (!Number.isFinite(height) || height < 1) return false;
  const previous = heightCache.get(key);
  if (previous !== undefined && Math.abs(previous - height) < 0.5) return false;
  heightCache.delete(key);
  heightCache.set(key, height);
  while (heightCache.size > MAX_CACHED_HEIGHTS) {
    const oldest = heightCache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    heightCache.delete(oldest);
  }
  return true;
}

export function requestWidgetMeasure(
  view: EditorView,
  element: HTMLElement,
  cacheKey?: string,
  ownerRange?: MeasuredWidgetRange,
): void {
  runOrDeferWidgetUpdate(view, () => {
    if (!cacheKey) {
      view.requestMeasure();
      return;
    }

    view.requestMeasure({
      key: element,
      read: () =>
        element.isConnected ? element.getBoundingClientRect().height : null,
      write: (height) => {
        if (height === null || !Number.isFinite(height) || height < 1) return;
        if (!cacheWidgetHeight(cacheKey, height)) return;
        if (ownerRange) {
          queueMicrotask(() => {
            runOrDeferWidgetUpdate(view, () => {
              if (view.destroyed) return;
              view.dispatch({
                effects: measuredWidgetHeightChanged.of(ownerRange),
                annotations: Transaction.addToHistory.of(false),
              });
            });
          });
        }
      },
    });
  });
}

export function clearWidgetHeightCache(): void {
  heightCache.clear();
}

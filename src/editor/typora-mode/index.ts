import {
  RangeSet,
  Prec,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { ensureSyntaxTree } from "@codemirror/language";
import type { Tree } from "@lezer/common";
import {
  activeRangeKey,
  collectActiveRanges,
  forceActiveRangesEffect,
  mapSourceRanges,
  mergeActiveRanges,
  type SourceRange,
} from "./active-range";
import {
  beginViewComposition,
  clearViewComposition,
  CompositionGuard,
  endViewComposition,
  runOrDeferWidgetUpdate,
} from "./composition-guard";
import {
  editorWidthBucket,
  measuredWidgetHeightChanged,
} from "./widgets/height-cache";
import { tableCreationKeymap, typoraCommandKeymap } from "./commands";
import { collectEmphasisDecorations } from "./decorations/emphasis";
import { collectHeadingDecorations } from "./decorations/heading";
import { collectCodeDecorations } from "./decorations/code";
import { collectImageDecorations } from "./decorations/image";
import { collectLinkDecorations } from "./decorations/link";
import {
  collectListDecorations,
  handleTaskCheckboxPointer,
} from "./decorations/list";
import { collectQuoteDecorations } from "./decorations/quote";
import { collectMathDecorations } from "./decorations/math";
import { collectMermaidDecorations } from "./decorations/mermaid";
import { collectHtmlDecorations } from "./decorations/html";
import { collectTableDecorations } from "./decorations/table";
import {
  createTyporaDecorationRanges,
  type DecorationRanges,
  type ReplacementRange,
  type TyporaDecorationRanges,
} from "./decorations/shared";
import {
  collectFootnoteDecorations,
  footnoteIndexField,
  footnoteIndexPlugin,
  handleFootnotePointer,
} from "./footnotes";
import { inputRuleExtensions } from "./input-rules";
import {
  changedSyntaxRanges,
  iterateSyntaxInRanges,
  mergeViewportRanges,
} from "./viewport-parser";
import { editorPerformanceMetrics } from "../performance/metrics";
import {
  handleSourceWidgetPointer,
  sourceRevealRefreshFacet,
} from "./widgets/reveal";
import { activeTableCellField, setActiveTableCellEffect } from "./widgets/table";
import { outlinePlugin } from "./outline";

export interface TyporaDecorationState {
  display: DecorationSet;
  atomic: RangeSet<Decoration>;
  replacementRanges: RangeSet<ReplacementRange>;
}

function emptyTyporaDecorationState(): TyporaDecorationState {
  return {
    display: Decoration.none,
    atomic: RangeSet.empty,
    replacementRanges: RangeSet.empty,
  };
}

function mapTyporaDecorationState(
  value: TyporaDecorationState,
  changes: Parameters<DecorationSet["map"]>[0],
): TyporaDecorationState {
  return {
    display: value.display.map(changes),
    atomic: value.atomic.map(changes),
    replacementRanges: value.replacementRanges.map(changes),
  };
}

const setTyporaDecorations = StateEffect.define<TyporaDecorationState>({
  map: mapTyporaDecorationState,
});

export const setLayoutDecorations = StateEffect.define<DecorationSet>({
  map: (value, changes) => value.map(changes),
});

const editorWidthBucketChanged = StateEffect.define<number>();

const typoraDecorationField = StateField.define<TyporaDecorationState>({
  create: emptyTyporaDecorationState,
  update(value, transaction) {
    let next = transaction.docChanged
      ? mapTyporaDecorationState(value, transaction.changes)
      : value;
    for (const effect of transaction.effects) {
      if (effect.is(setTyporaDecorations)) next = effect.value;
      else if (effect.is(forceActiveRangesEffect)) {
        next = revealForcedRanges(next, effect.value);
      }
    }
    return next;
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.display),
    EditorView.atomicRanges.from(field, (value) => () => value.atomic),
  ],
});

export const typoraLayoutDecorationField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = transaction.docChanged ? value.map(transaction.changes) : value;
    for (const effect of transaction.effects) {
      if (effect.is(setLayoutDecorations)) next = effect.value;
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function revealForcedRanges(
  value: TyporaDecorationState,
  ranges: readonly SourceRange[],
): TyporaDecorationState {
  let display = value.display;
  let atomic = value.atomic;
  let changed = false;

  for (const range of mergeActiveRanges(ranges)) {
    const removed = new Set<Decoration>();
    atomic.between(range.from, range.to, (from, to, decoration) => {
      if (from < range.to && to > range.from) removed.add(decoration);
    });
    if (removed.size === 0) continue;

    display = display.update({
      filterFrom: range.from,
      filterTo: range.to,
      filter: (_from, _to, decoration) => !removed.has(decoration),
    });
    atomic = atomic.update({
      filterFrom: range.from,
      filterTo: range.to,
      filter: (_from, _to, decoration) => !removed.has(decoration),
    });
    changed = true;
  }

  return changed ? { ...value, display, atomic } : value;
}

interface DecorationBuildResult {
  structural: TyporaDecorationState;
  layout: DecorationSet;
  activeRanges: SourceRange[];
}

function createDecorationLayers(
  view: EditorView,
  currentStructural: TyporaDecorationState,
  structuralRanges: readonly SourceRange[],
  replaceAllStructural: boolean,
  currentLayout: DecorationSet,
  layoutRanges: readonly SourceRange[],
  replaceAllLayout: boolean,
  initialActiveRanges = collectStateActiveRanges(view),
  expandMultiLineSelection = true,
  completeSyntaxTree = false,
): DecorationBuildResult {
  const started = performance.now();
  const parsedThrough = Math.max(
    0,
    ...structuralRanges.map((range) => range.to),
    ...layoutRanges.map((range) => range.to),
  );
  const structuralTree =
    parsedThrough > 0
      ? ensureSyntaxTree(
          view.state,
          parsedThrough,
          completeSyntaxTree || replaceAllStructural || replaceAllLayout
            ? Number.POSITIVE_INFINITY
            : 25,
        ) ?? undefined
      : undefined;
  let activeRanges = initialActiveRanges;
  let structural = updateStructuralDecorations(
    view,
    currentStructural,
    structuralRanges,
    activeRanges,
    replaceAllStructural,
    structuralTree,
  );

  if (expandMultiLineSelection && hasMultiLineSelection(view)) {
    const expandedActiveRanges = mergeActiveRanges([
      ...activeRanges,
      ...collectActiveRanges(view.state, structural.replacementRanges),
    ]);
    if (activeRangeKey(expandedActiveRanges) !== activeRangeKey(activeRanges)) {
      const activeStructuralRanges = mergeViewportRanges([
        ...structuralRanges,
        ...activeRanges,
        ...expandedActiveRanges,
      ]);
      activeRanges = expandedActiveRanges;
      structural = updateStructuralDecorations(
        view,
        structural,
        activeStructuralRanges,
        activeRanges,
        replaceAllStructural,
        structuralTree,
      );
    }
  }

  const layout = updateLayoutDecorations(
    view,
    currentLayout,
    layoutRanges,
    activeRanges,
    replaceAllLayout,
    structuralTree,
  );

  editorPerformanceMetrics.record({
    name: "typora-decoration",
    durationMs: performance.now() - started,
    documentLength: view.state.doc.length,
    viewportCharacters: rangeCharacters(layoutRanges),
  });
  return { structural, layout, activeRanges };
}

function updateLayoutDecorations(
  view: EditorView,
  current: DecorationSet,
  ranges: readonly SourceRange[],
  activeRanges: readonly SourceRange[],
  replaceAll: boolean,
  tree?: Tree,
): DecorationSet {
  if (ranges.length === 0) return current;
  let layout = replaceAll ? Decoration.none : current;
  if (!replaceAll) {
    for (const range of ranges) {
      layout = layout.update({
        filterFrom: range.from,
        filterTo: range.to,
        filter: () => false,
      });
    }
  }
  return layout.update({
    add: collectLayoutDecorationRanges(view, ranges, activeRanges, tree),
    sort: true,
  });
}

function updateStructuralDecorations(
  view: EditorView,
  current: TyporaDecorationState,
  ranges: readonly SourceRange[],
  activeRanges: readonly SourceRange[],
  replaceAll: boolean,
  tree?: Tree,
): TyporaDecorationState {
  if (ranges.length === 0) return current;
  const additions = collectStructuralDecorationRanges(
    view,
    ranges,
    activeRanges,
    tree,
  );
  let display = replaceAll ? Decoration.none : current.display;
  let atomic = replaceAll ? Decoration.none : current.atomic;
  let replacementRanges = replaceAll
    ? RangeSet.empty
    : current.replacementRanges;

  if (!replaceAll) {
    for (const range of ranges) {
      display = display.update({
        filterFrom: range.from,
        filterTo: range.to,
        filter: () => false,
      });
      atomic = atomic.update({
        filterFrom: range.from,
        filterTo: range.to,
        filter: () => false,
      });
      replacementRanges = replacementRanges.update({
        filterFrom: range.from,
        filterTo: range.to,
        filter: () => false,
      });
    }
  }

  return {
    display: display.update({ add: additions.display, sort: true }),
    atomic: atomic.update({ add: additions.atomic, sort: true }),
    replacementRanges: replacementRanges.update({
      add: additions.replacementRanges,
      sort: true,
    }),
  };
}

function collectStructuralDecorationRanges(
  view: EditorView,
  ranges: readonly SourceRange[],
  activeRanges: readonly SourceRange[],
  tree?: Tree,
): TyporaDecorationRanges {
  const decorations = createTyporaDecorationRanges();

  iterateSyntaxInRanges(
    view.state,
    ranges,
    (node) => {
      collectMermaidDecorations(node, view, activeRanges, decorations);
      collectImageDecorations(node, view, activeRanges, decorations);
      collectMathDecorations(node, view, activeRanges, decorations);
      collectHtmlDecorations(node, view, activeRanges, decorations);
      collectTableDecorations(node, view, activeRanges, decorations);
    },
    tree,
  );
  return decorations;
}

function collectLayoutDecorationRanges(
  view: EditorView,
  ranges: readonly SourceRange[],
  activeRanges: readonly SourceRange[],
  tree?: Tree,
): DecorationRanges {
  const decorations = createTyporaDecorationRanges().display;

  iterateSyntaxInRanges(view.state, ranges, (node) => {
    collectHeadingDecorations(node, activeRanges, decorations);
    collectEmphasisDecorations(node, activeRanges, decorations);
    collectLinkDecorations(node, view, activeRanges, decorations);
    collectListDecorations(node, view, activeRanges, decorations);
    collectQuoteDecorations(node, view, activeRanges, decorations);
    collectCodeDecorations(node, view, activeRanges, ranges, decorations);
    collectFootnoteDecorations(node, view.state, decorations);
  }, tree);
  return decorations;
}

function rangeCharacters(ranges: readonly SourceRange[]): number {
  return ranges.reduce((total, range) => total + range.to - range.from, 0);
}

function collectStateActiveRanges(view: EditorView): SourceRange[] {
  return collectActiveRanges(
    view.state,
    view.state.field(typoraDecorationField).replacementRanges,
  );
}

function hasMultiLineSelection(view: EditorView): boolean {
  return view.state.selection.ranges.some(
    (selection) =>
      !selection.empty &&
      view.state.doc.lineAt(selection.from).number !==
        view.state.doc.lineAt(selection.to).number,
  );
}

class TyporaModeView {
  private readonly composition = new CompositionGuard();
  private activeRanges: SourceRange[] = [];
  private forcedActiveRanges: SourceRange[] = [];
  private pendingStructuralRanges: SourceRange[] = [];
  private pendingLayoutRanges: SourceRange[] = [];
  private replaceAllStructural = true;
  private replaceAllLayout = true;
  private refreshQueued = false;
  private completeSyntaxTree = false;
  private measureAfterRefresh = false;
  private destroyed = false;

  constructor(private readonly view: EditorView) {
    this.activeRanges = collectStateActiveRanges(view);
    this.requestRefresh(view);
  }

  update(update: ViewUpdate): void {
    const tableCellChanged = update.transactions.some((transaction) =>
      transaction.effects.some((effect) => effect.is(setActiveTableCellEffect)),
    );
    if (tableCellChanged) {
      const previous = update.startState.field(activeTableCellField, false);
      const next = update.state.field(activeTableCellField, false);
      this.pendingStructuralRanges = mergeViewportRanges([
        ...this.pendingStructuralRanges,
        ...[previous, next]
          .filter((cell): cell is NonNullable<typeof cell> => cell !== null)
          .map((cell) => ({ from: cell.tableFrom, to: cell.tableFrom + 1 })),
      ]);
    }
    const measuredWidgetRanges = update.transactions.flatMap((transaction) =>
      transaction.effects
        .filter((effect) => effect.is(measuredWidgetHeightChanged))
        .map((effect) => effect.value),
    );
    if (measuredWidgetRanges.length > 0) {
      this.measureAfterRefresh = true;
      this.pendingStructuralRanges = mergeViewportRanges([
        ...this.pendingStructuralRanges,
        ...measuredWidgetRanges,
      ]);
    }
    if (update.docChanged) {
      if (update.transactions.some((transaction) => transaction.isUserEvent("input.paste"))) {
        this.completeSyntaxTree = true;
      }
      this.activeRanges = mapSourceRanges(this.activeRanges, update.changes);
      this.forcedActiveRanges = mapSourceRanges(
        this.forcedActiveRanges,
        update.changes,
      );
      this.pendingStructuralRanges = mergeViewportRanges([
        ...mapSourceRanges(this.pendingStructuralRanges, update.changes),
        ...changedSyntaxRanges(update),
      ]);
      this.pendingLayoutRanges = mergeViewportRanges([
        ...mapSourceRanges(this.pendingLayoutRanges, update.changes),
        ...changedSyntaxRanges(update),
      ]);
    }

    if (update.transactions.some((transaction) => transaction.reconfigured)) {
      this.replaceAllStructural = true;
      this.replaceAllLayout = true;
    }
    if (
      update.transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(editorWidthBucketChanged)),
      )
    ) {
      this.replaceAllStructural = true;
    }

    if (this.composition.isActive(update.view.composing)) {
      return;
    }

    const forcedActiveRanges = update.transactions.flatMap((transaction) =>
      transaction.effects
        .filter((effect) => effect.is(forceActiveRangesEffect))
        .flatMap((effect) => effect.value),
    );
    if (forcedActiveRanges.length > 0) {
      this.forcedActiveRanges = mergeActiveRanges([
        ...this.forcedActiveRanges,
        ...forcedActiveRanges,
      ]);
      const nextActiveRanges = mergeActiveRanges([
        ...collectStateActiveRanges(update.view),
        ...this.forcedActiveRanges,
      ]);
      const decorationsRefreshed = update.transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(setTyporaDecorations)),
      );
      if (decorationsRefreshed) {
        this.activeRanges = nextActiveRanges;
        this.forcedActiveRanges = [];
        return;
      } else {
        this.pendingStructuralRanges = mergeViewportRanges([
          ...this.pendingStructuralRanges,
          ...this.activeRanges,
          ...nextActiveRanges,
        ]);
        this.pendingLayoutRanges = mergeViewportRanges([
          ...this.pendingLayoutRanges,
          ...this.activeRanges,
          ...nextActiveRanges,
        ]);
        this.activeRanges = nextActiveRanges;
      }
      this.requestRefresh(update.view);
      return;
    }

    const nextActiveRanges = collectStateActiveRanges(update.view);
    if (
      (update.selectionSet || update.docChanged) &&
      activeRangeKey(nextActiveRanges) !== activeRangeKey(this.activeRanges)
    ) {
      this.pendingStructuralRanges = mergeViewportRanges([
        ...this.pendingStructuralRanges,
        ...this.activeRanges,
        ...nextActiveRanges,
      ]);
      this.pendingLayoutRanges = mergeViewportRanges([
        ...this.pendingLayoutRanges,
        ...this.activeRanges,
        ...nextActiveRanges,
      ]);
      this.activeRanges = nextActiveRanges;
    }

    if (
      update.docChanged ||
      this.replaceAllStructural ||
      this.replaceAllLayout ||
      this.pendingStructuralRanges.length > 0 ||
      this.pendingLayoutRanges.length > 0
    ) {
      this.requestRefresh(update.view);
    }
  }

  compositionStarted(view: EditorView): void {
    this.composition.start();
    beginViewComposition(view);
  }

  compositionUpdated(view: EditorView): void {
    this.composition.update();
    beginViewComposition(view);
  }

  compositionEnded(view: EditorView): void {
    const ended = this.composition.end();
    endViewComposition(view);
    if (!ended) return;

    const nextActiveRanges = collectStateActiveRanges(view);
    if (activeRangeKey(nextActiveRanges) !== activeRangeKey(this.activeRanges)) {
      this.pendingStructuralRanges = mergeViewportRanges([
        ...this.pendingStructuralRanges,
        ...this.activeRanges,
        ...nextActiveRanges,
      ]);
      this.activeRanges = nextActiveRanges;
    }
    this.pendingLayoutRanges = mergeViewportRanges([
      ...this.pendingLayoutRanges,
      ...this.activeRanges,
      ...nextActiveRanges,
    ]);
    this.requestRefresh(view);
  }

  destroy(): void {
    this.destroyed = true;
    clearViewComposition(this.view);
  }

  private requestRefresh(view: EditorView): void {
    if (this.refreshQueued) return;
    this.refreshQueued = true;
    queueMicrotask(() => {
      this.refreshQueued = false;
      if (
        this.destroyed ||
        view.destroyed ||
        this.composition.isActive(view.composing)
      ) {
        return;
      }
      const activeRanges = mergeActiveRanges([
        ...collectStateActiveRanges(view),
        ...this.forcedActiveRanges,
      ]);
      const replaceAllStructural = this.replaceAllStructural;
      const replaceAllLayout = this.replaceAllLayout;
      const measureAfterRefresh = this.measureAfterRefresh;
      const structuralRanges = replaceAllStructural
        ? [{ from: 0, to: view.state.doc.length }]
        : this.pendingStructuralRanges;
      const layoutRanges = replaceAllLayout
        ? [{ from: 0, to: view.state.doc.length }]
        : this.pendingLayoutRanges;
      const build = createDecorationLayers(
        view,
        view.state.field(typoraDecorationField),
        structuralRanges,
        replaceAllStructural,
        view.state.field(typoraLayoutDecorationField),
        layoutRanges,
        replaceAllLayout,
        activeRanges,
        true,
        this.completeSyntaxTree,
      );
      this.replaceAllStructural = false;
      this.replaceAllLayout = false;
      this.pendingStructuralRanges = [];
      this.pendingLayoutRanges = [];
      this.forcedActiveRanges = [];
      this.completeSyntaxTree = false;
      this.measureAfterRefresh = false;
      this.activeRanges = build.activeRanges;
      const effects = [setLayoutDecorations.of(build.layout)];
      if (replaceAllStructural || structuralRanges.length > 0) {
        effects.unshift(setTyporaDecorations.of(build.structural));
      }
      view.dispatch({
        effects,
        annotations: Transaction.addToHistory.of(false),
      });
      if (measureAfterRefresh) view.requestMeasure();
    });
  }
}

const typoraViewPlugin = ViewPlugin.fromClass(TyporaModeView, {
  eventHandlers: {
    mousedown(event, view) {
      return (
        handleTaskCheckboxPointer(event, view) ||
        handleFootnotePointer(event, view) ||
        handleSourceWidgetPointer(event, view)
      );
    },
    compositionstart(_event, view) {
      this.compositionStarted(view);
      return false;
    },
    compositionupdate(_event, view) {
      this.compositionUpdated(view);
      return false;
    },
    compositionend(_event, view) {
      this.compositionEnded(view);
      return false;
    },
  },
});

const editorWidthObserver = ViewPlugin.fromClass(
  class {
    private bucket: number;
    private readonly observer: ResizeObserver | null;

    constructor(private readonly view: EditorView) {
      this.bucket = editorWidthBucket(view);
      this.observer = typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => this.widthChanged());
      this.observer?.observe(view.contentDOM);
    }

    destroy(): void {
      this.observer?.disconnect();
    }

    private widthChanged(): void {
      const next = editorWidthBucket(this.view);
      if (next === this.bucket) return;
      this.bucket = next;
      runOrDeferWidgetUpdate(this.view, () => {
        if (this.view.destroyed) return;
        this.view.dispatch({
          effects: editorWidthBucketChanged.of(next),
          annotations: Transaction.addToHistory.of(false),
        });
        this.view.requestMeasure();
      });
    }
  },
);

export function typoraMode() {
  return [
    activeTableCellField,
    typoraDecorationField,
    typoraLayoutDecorationField,
    sourceRevealRefreshFacet.of((view, ranges) => {
      const activeRanges = mergeActiveRanges(ranges);
      const build = createDecorationLayers(
        view,
        view.state.field(typoraDecorationField),
        activeRanges,
        false,
        view.state.field(typoraLayoutDecorationField),
        activeRanges,
        false,
        activeRanges,
        false,
      );
      return [
        setTyporaDecorations.of(build.structural),
        setLayoutDecorations.of(build.layout),
      ];
    }),
    footnoteIndexField,
    footnoteIndexPlugin,
    outlinePlugin,
    Prec.highest(keymap.of(tableCreationKeymap)),
    typoraViewPlugin,
    editorWidthObserver,
    EditorView.domEventHandlers({
      beforeinput(event) {
        // Input rules must never run while the browser owns an IME composition.
        return event.isComposing ? false : false;
      },
    }),
    ...inputRuleExtensions,
  ];
}

export { typoraCommandKeymap };

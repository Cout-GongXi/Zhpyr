import { syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  StateEffect,
  StateField,
  type ChangeDesc,
  type EditorState,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { DecorationRanges } from "./decorations/shared";

export interface FootnoteEntry {
  label: string;
  key: string;
  from: number;
  to: number;
}

export interface FootnoteIndex {
  refs: FootnoteEntry[];
  defs: FootnoteEntry[];
  duplicateKeys: Set<string>;
}

const EMPTY_INDEX: FootnoteIndex = { refs: [], defs: [], duplicateKeys: new Set() };

const setFootnoteIndex = StateEffect.define<FootnoteIndex>({
  map: (value, changes) => mapIndex(value, changes),
});

export const footnoteIndexField = StateField.define<FootnoteIndex>({
  create: buildFootnoteIndex,
  update(value, transaction) {
    let next = transaction.docChanged ? mapIndex(value, transaction.changes) : value;
    for (const effect of transaction.effects) {
      if (effect.is(setFootnoteIndex)) next = effect.value;
    }
    return next;
  },
});

export function collectFootnoteDecorations(
  node: SyntaxNodeRef,
  state: EditorState,
  decorations: DecorationRanges,
): void {
  const index = state.field(footnoteIndexField, false) ?? EMPTY_INDEX;
  if (node.name === "Link") {
    const entry = footnoteAt(index.refs, node.from, node.to);
    if (!entry) return;
    const defined = index.defs.some((definition) => definition.key === entry.key);
    decorations.push(
      Decoration.mark({
        class: `cm-md-footnote-ref ${defined ? "cm-md-footnote-ref-defined" : "cm-md-footnote-ref-missing"}`,
        attributes: {
          "data-footnote-label": entry.label,
          title: defined ? `跳转到脚注 ${entry.label}` : `未定义脚注 ${entry.label}`,
        },
      }).range(node.from, node.to),
    );
    return;
  }

  if (node.name === "LinkReference") {
    const entry = footnoteAt(index.defs, node.from, node.to);
    if (!entry) return;
    const duplicate = index.duplicateKeys.has(entry.key);
    decorations.push(
      Decoration.mark({
        class: `cm-md-footnote-def ${duplicate ? "cm-md-footnote-def-duplicate" : ""}`,
        attributes: {
          "data-footnote-label": entry.label,
          title: duplicate ? `重复脚注定义 ${entry.label}` : `脚注定义 ${entry.label}`,
        },
      }).range(node.from, node.to),
    );
  }
}

const footnoteReturnStack = new WeakMap<EditorView, number[]>();

export function handleFootnotePointer(event: MouseEvent, view: EditorView): boolean {
  if (event.button !== 0 || view.composing) return false;
  const target = event.target;
  if (!(target instanceof Element)) return false;

  const reference = target.closest<HTMLElement>(".cm-md-footnote-ref");
  if (reference) {
    const label = reference.dataset.footnoteLabel;
    if (!label) return false;
    const index = view.state.field(footnoteIndexField, false);
    const definition = index?.defs.find((entry) => entry.key === normalizeLabel(label));
    if (!definition) return false;
    event.preventDefault();
    const stack = footnoteReturnStack.get(view) ?? [];
    stack.push(view.state.selection.main.head);
    footnoteReturnStack.set(view, stack);
    view.dispatch({
      selection: EditorSelection.cursor(definition.from),
      scrollIntoView: true,
      userEvent: "select.footnote",
    });
    view.focus();
    return true;
  }

  const definition = target.closest<HTMLElement>(".cm-md-footnote-def");
  if (definition) {
    const stack = footnoteReturnStack.get(view);
    const position = stack?.pop();
    if (position === undefined) return false;
    event.preventDefault();
    view.dispatch({
      selection: EditorSelection.cursor(Math.min(position, view.state.doc.length)),
      scrollIntoView: true,
      userEvent: "select.footnote-return",
    });
    view.focus();
    return true;
  }

  return false;
}

export const footnoteIndexPlugin = ViewPlugin.fromClass(
  class {
    private timer: number | undefined;
    private expectedState: EditorState | undefined;

    update(update: ViewUpdate): void {
      if (update.docChanged) this.schedule(update.view, update.state);
    }

    destroy(): void {
      if (this.timer !== undefined) window.clearTimeout(this.timer);
    }

    private schedule(view: EditorView, state: EditorState): void {
      if (this.timer !== undefined) window.clearTimeout(this.timer);
      this.expectedState = state;
      this.timer = window.setTimeout(() => {
        this.timer = undefined;
        if (view.destroyed || view.composing || view.state !== this.expectedState) return;
        view.dispatch({ effects: setFootnoteIndex.of(buildFootnoteIndex(view.state)) });
      }, 160);
    }
  },
);

export function buildFootnoteIndex(state: EditorState): FootnoteIndex {
  const refs: FootnoteEntry[] = [];
  const defs: FootnoteEntry[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === "Link") {
        const parsed = parseFootnoteReference(state.sliceDoc(node.from, node.to));
        if (parsed) refs.push({ ...parsed, from: node.from, to: node.to });
      } else if (node.name === "LinkReference") {
        const parsed = parseFootnoteDefinition(state.sliceDoc(node.from, node.to));
        if (parsed) defs.push({ ...parsed, from: node.from, to: node.to });
      }
    },
  });
  const seen = new Set<string>();
  const duplicateKeys = new Set<string>();
  for (const definition of defs) {
    if (seen.has(definition.key)) duplicateKeys.add(definition.key);
    seen.add(definition.key);
  }
  return { refs, defs, duplicateKeys };
}

function parseFootnoteReference(source: string): Pick<FootnoteEntry, "label" | "key"> | null {
  const match = source.match(/^\[\^([^\]\n]+)\]$/);
  if (!match) return null;
  return { label: match[1], key: normalizeLabel(match[1]) };
}

function parseFootnoteDefinition(source: string): Pick<FootnoteEntry, "label" | "key"> | null {
  const match = source.match(/^\[\^([^\]\n]+)\]:/);
  if (!match) return null;
  return { label: match[1], key: normalizeLabel(match[1]) };
}

function normalizeLabel(label: string): string {
  return label.trim().toLowerCase();
}

function footnoteAt(entries: readonly FootnoteEntry[], from: number, to: number): FootnoteEntry | undefined {
  return entries.find((entry) => entry.from === from && entry.to === to);
}

function mapIndex(index: FootnoteIndex, changes: ChangeDesc): FootnoteIndex {
  return {
    refs: index.refs.map((entry) => mapEntry(entry, changes)),
    defs: index.defs.map((entry) => mapEntry(entry, changes)),
    duplicateKeys: new Set(index.duplicateKeys),
  };
}

function mapEntry(entry: FootnoteEntry, changes: ChangeDesc): FootnoteEntry {
  return {
    ...entry,
    from: changes.mapPos(entry.from),
    to: changes.mapPos(entry.to),
  };
}

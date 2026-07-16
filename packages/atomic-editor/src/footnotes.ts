import { RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import {
  atomicDocumentIndexField,
  normalizeFootnoteLabel,
  type AtomicFootnoteEntry,
} from "./document-index";

class FootnoteWidget extends WidgetType {
  constructor(
    readonly kind: "reference" | "definition",
    readonly entry: AtomicFootnoteEntry,
    readonly state: "defined" | "missing" | "duplicate",
  ) {
    super();
  }

  eq(other: FootnoteWidget): boolean {
    return this.kind === other.kind && this.entry.label === other.entry.label &&
      this.entry.key === other.entry.key && this.state === other.state;
  }

  toDOM(): HTMLElement {
    const element = document.createElement(this.kind === "reference" ? "sup" : "span");
    element.className = `cm-atomic-footnote-${this.kind} is-${this.state}`;
    element.dataset.footnoteKey = this.entry.key;
    element.dataset.footnoteKind = this.kind;
    element.textContent = this.kind === "reference" ? this.entry.label : `${this.entry.label}.`;
    element.title = this.title();
    element.setAttribute("role", "link");
    element.setAttribute("aria-label", this.title());
    return element;
  }

  ignoreEvent(event: Event): boolean {
    return !(event instanceof MouseEvent && event.type === "mousedown");
  }

  private title(): string {
    if (this.state === "missing") return `Missing footnote definition: ${this.entry.label}`;
    if (this.state === "duplicate") return `Duplicate footnote definition: ${this.entry.label}`;
    return this.kind === "reference"
      ? `Go to footnote ${this.entry.label}`
      : `Return from footnote ${this.entry.label}`;
  }
}

const returnPositions = new WeakMap<EditorView, number[]>();

export function footnotePreview() {
  return [
    ViewPlugin.fromClass(class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildDecorations(update.view);
        }
      }
    }, { decorations: (plugin) => plugin.decorations }),
    EditorView.domEventHandlers({
      mousedown(event, view) {
        if (event.button !== 0 || view.composing) return false;
        const target = event.target;
        if (!(target instanceof Element)) return false;
        const widget = target.closest<HTMLElement>("[data-footnote-kind][data-footnote-key]");
        if (!widget) return false;
        const key = normalizeFootnoteLabel(widget.dataset.footnoteKey ?? "");
        const kind = widget.dataset.footnoteKind;
        const index = view.state.field(atomicDocumentIndexField);
        if (kind === "reference") {
          const definition = index.footnoteDefinitions.find((entry) => entry.key === key);
          if (!definition) return false;
          const stack = returnPositions.get(view) ?? [];
          stack.push(view.state.selection.main.head);
          returnPositions.set(view, stack);
          navigate(view, definition.from, "select.atomic-footnote");
        } else {
          const position = returnPositions.get(view)?.pop();
          if (position === undefined) return false;
          navigate(view, position, "select.atomic-footnote-return");
        }
        event.preventDefault();
        return true;
      },
    }),
  ];
}

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const index = view.state.field(atomicDocumentIndexField);
  const selection = view.state.selection.main;
  const definitions = new Set(index.footnoteDefinitions.map((entry) => entry.key));
  const entries = [
    ...index.footnoteReferences.map((entry) => ({ kind: "reference" as const, entry })),
    ...index.footnoteDefinitions.map((entry) => ({ kind: "definition" as const, entry })),
  ].sort((a, b) => a.entry.from - b.entry.from || a.entry.to - b.entry.to);

  for (const { kind, entry } of entries) {
    if (!view.visibleRanges.some((range) => entry.from <= range.to && entry.to >= range.from)) continue;
    const selected = selection.from <= entry.to && selection.to >= entry.from;
    const state = kind === "definition" && index.duplicateFootnoteKeys.has(entry.key)
      ? "duplicate"
      : definitions.has(entry.key) ? "defined" : "missing";
    const decoration = selected
      ? Decoration.mark({
          class: `cm-atomic-footnote-source is-${state}`,
          attributes: {
            "data-footnote-kind": kind,
            "data-footnote-key": entry.key,
          },
        })
      : Decoration.replace({ widget: new FootnoteWidget(kind, entry, state) });
    builder.add(entry.from, entry.to, decoration);
  }
  return builder.finish();
}

function navigate(view: EditorView, position: number, userEvent: string): void {
  const target = Math.min(Math.max(0, position), view.state.doc.length);
  view.dispatch({
    selection: { anchor: target },
    effects: EditorView.scrollIntoView(target, { y: "center" }),
    userEvent,
  });
  view.focus();
}

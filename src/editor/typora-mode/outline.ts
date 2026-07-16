import { syntaxTree } from "@codemirror/language";
import { EditorSelection, Facet, type EditorState } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";

export interface OutlineItem {
  id: string;
  level: number;
  title: string;
  from: number;
  to: number;
}

export interface OutlineSnapshot {
  items: OutlineItem[];
  activeId: string | null;
}

export const outlineCallbackFacet = Facet.define<
  ((snapshot: OutlineSnapshot) => void) | null,
  ((snapshot: OutlineSnapshot) => void) | null
>({
  combine(values) {
    return values.find((value) => value !== null) ?? null;
  },
});

export const outlinePlugin = ViewPlugin.fromClass(
  class {
    private items: OutlineItem[] = [];
    private activeId: string | null = null;
    private timer: number | undefined;
    private expectedState: EditorState | undefined;

    constructor(private readonly view: EditorView) {
      this.rebuild(view);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged) this.schedule(update.view, update.state);
      if (update.selectionSet || update.viewportChanged || update.docChanged) {
        this.updateActive(update.view);
      }
    }

    destroy(): void {
      if (this.timer !== undefined) window.clearTimeout(this.timer);
    }

    private schedule(view: EditorView, state: EditorState): void {
      if (this.timer !== undefined) window.clearTimeout(this.timer);
      this.expectedState = state;
      this.timer = window.setTimeout(() => {
        this.timer = undefined;
        if (!view.destroyed && !view.composing && view.state === this.expectedState) {
          this.rebuild(view);
        }
      }, 160);
    }

    private rebuild(view: EditorView): void {
      this.items = collectOutlineItems(view);
      this.updateActive(view, true);
    }

    private updateActive(view: EditorView, force = false): void {
      const position = view.state.selection.main.head;
      let active: OutlineItem | undefined;
      for (const item of this.items) {
        if (item.from <= position) active = item;
        else break;
      }
      const nextActiveId = active?.id ?? null;
      if (!force && nextActiveId === this.activeId) return;
      this.activeId = nextActiveId;
      view.state.facet(outlineCallbackFacet)?.({
        items: this.items,
        activeId: this.activeId,
      });
    }
  },
);

export function collectOutlineItems(view: EditorView): OutlineItem[] {
  const items: OutlineItem[] = [];
  const doc = view.state.doc;
  syntaxTree(view.state).iterate({
    enter(node) {
      const level = headingLevel(node.name);
      if (!level) return;
      const line = doc.lineAt(node.from);
      const raw = doc.sliceString(node.from, node.to);
      const title = headingTitle(raw).trim() || "未命名标题";
      items.push({
        id: `${node.from}:${node.to}`,
        level,
        title,
        from: node.from,
        to: node.to,
      });
      if (line.from === node.from) return;
    },
  });
  return items;
}

export function scrollToOutlineItem(view: EditorView, item: OutlineItem): void {
  view.dispatch({
    selection: EditorSelection.cursor(Math.min(item.from, view.state.doc.length)),
    scrollIntoView: true,
    userEvent: "select.outline",
  });
  view.focus();
}

function headingLevel(name: string): number | null {
  const atx = name.match(/^ATXHeading([1-6])$/);
  if (atx) return Number(atx[1]);
  if (name === "SetextHeading1") return 1;
  if (name === "SetextHeading2") return 2;
  return null;
}

function headingTitle(raw: string): string {
  return raw
    .replace(/^#{1,6}\s*/, "")
    .replace(/\s+#+\s*$/, "")
    .replace(/\n[=-]+\s*$/, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`~]/g, "");
}

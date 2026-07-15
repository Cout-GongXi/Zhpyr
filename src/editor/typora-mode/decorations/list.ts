import { Decoration, type EditorView } from "@codemirror/view";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import type { DecorationRanges } from "./shared";

function ownerListItem(node: SyntaxNode): SyntaxNode | null {
  let current: SyntaxNode | null = node.parent;
  while (current && current.name !== "ListItem") current = current.parent;
  return current;
}

function hasTask(listItem: SyntaxNode): boolean {
  return listItem.getChild("Task") !== null;
}

export function collectListDecorations(
  node: SyntaxNodeRef,
  view: EditorView,
  activeRanges: readonly SourceRange[],
  decorations: DecorationRanges,
): void {
  if (node.name === "ListMark") {
    const listItem = ownerListItem(node.node);
    if (!listItem) return;

    if (rangeIsActive(listItem.from, listItem.to, activeRanges)) {
      decorations.push(
        Decoration.mark({ class: "cm-md-list-marker-source" }).range(
          node.from,
          node.to,
        ),
      );
      return;
    }

    const source = view.state.doc.sliceString(node.from, node.to);
    const markerClass = hasTask(listItem)
      ? "cm-md-list-marker-hidden"
      : /^\d/.test(source)
        ? "cm-md-list-marker-ordered"
        : "cm-md-list-marker-bullet";
    decorations.push(
      Decoration.mark({ class: `cm-md-list-marker ${markerClass}` }).range(
        node.from,
        node.to,
      ),
    );
    return;
  }

  if (node.name !== "TaskMarker") return;
  const listItem = ownerListItem(node.node);
  if (!listItem) return;

  if (rangeIsActive(listItem.from, listItem.to, activeRanges)) {
    decorations.push(
      Decoration.mark({ class: "cm-md-task-marker-source" }).range(
        node.from,
        node.to,
      ),
    );
    return;
  }

  const source = view.state.doc.sliceString(node.from, node.to);
  const checked = /^\[[xX]\]$/.test(source);
  decorations.push(
    Decoration.mark({
      class: `cm-md-task-checkbox${checked ? " cm-md-task-checkbox-checked" : ""}`,
      attributes: {
        "aria-checked": String(checked),
        "data-task-checked": String(checked),
        "data-task-from": String(node.from),
        role: "checkbox",
        title: checked ? "标记为未完成" : "标记为已完成",
      },
    }).range(node.from, node.to),
  );
}

export function handleTaskCheckboxPointer(
  event: MouseEvent,
  view: EditorView,
): boolean {
  if (event.button !== 0 || view.composing) return false;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const checkbox = target.closest<HTMLElement>(".cm-md-task-checkbox");
  if (!checkbox) return false;

  const from = Number(checkbox.dataset.taskFrom);
  if (!Number.isInteger(from)) return false;
  const source = view.state.doc.sliceString(from, from + 3);
  if (!/^\[[ xX]\]$/.test(source)) return false;

  event.preventDefault();
  view.dispatch({
    changes: {
      from,
      to: from + 3,
      insert: /^\[[xX]\]$/.test(source) ? "[ ]" : "[x]",
    },
    scrollIntoView: false,
    userEvent: "input.task-toggle",
  });
  return true;
}

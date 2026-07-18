import { EditorSelection, type ChangeSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { atomicTransactionOrigin } from "@zphyr/atomic-editor";

function dispatch(view: EditorView, changes: ChangeSpec | readonly ChangeSpec[], anchor?: number, head?: number): boolean {
  if (view.state.readOnly || view.composing) return false;
  view.dispatch({
    changes,
    selection: anchor === undefined ? undefined : EditorSelection.single(anchor, head ?? anchor),
    annotations: atomicTransactionOrigin.of("user"),
    userEvent: "input",
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function toggleInline(view: EditorView, open: string, close = open): boolean {
  const range = view.state.selection.main;
  const selected = view.state.sliceDoc(range.from, range.to);
  const wrapped = range.from >= open.length && view.state.sliceDoc(range.from - open.length, range.from) === open
    && view.state.sliceDoc(range.to, range.to + close.length) === close;
  if (wrapped) {
    return dispatch(view, [
      { from: range.to, to: range.to + close.length },
      { from: range.from - open.length, to: range.from },
    ], range.from - open.length, range.to - open.length);
  }
  if (range.empty) return dispatch(view, { from: range.from, insert: open + close }, range.from + open.length);
  return dispatch(view, { from: range.from, to: range.to, insert: open + selected + close }, range.from + open.length, range.to + open.length);
}

function selectedLines(view: EditorView) {
  const range = view.state.selection.main;
  const first = view.state.doc.lineAt(range.from);
  const last = view.state.doc.lineAt(Math.max(range.from, range.to - (range.to > range.from ? 1 : 0)));
  return { range, first, last };
}

export function setHeading(view: EditorView, level: number): boolean {
  const { first, last } = selectedLines(view);
  const changes: ChangeSpec[] = [];
  for (let number = first.number; number <= last.number; number += 1) {
    const line = view.state.doc.line(number);
    const match = line.text.match(/^\s{0,3}(?:#{1,6}\s+)?/)!;
    const prefix = level > 0 ? `${"#".repeat(level)} ` : "";
    changes.push({ from: line.from, to: line.from + match[0].length, insert: prefix });
  }
  return dispatch(view, changes);
}

export function changeHeadingLevel(view: EditorView, delta: -1 | 1): boolean {
  const { first, last } = selectedLines(view);
  const changes: ChangeSpec[] = [];
  for (let number = first.number; number <= last.number; number += 1) {
    const line = view.state.doc.line(number);
    const match = line.text.match(/^(\s{0,3})(#{1,6})\s+/);
    if (!match) continue;
    const level = Math.min(6, Math.max(0, match[2].length + delta));
    changes.push({ from: line.from, to: line.from + match[0].length, insert: level ? `${match[1]}${"#".repeat(level)} ` : match[1] });
  }
  return changes.length > 0 && dispatch(view, changes);
}

export type LinePrefixKind = "quote" | "ordered" | "unordered" | "task";

export function toggleLinePrefix(view: EditorView, kind: LinePrefixKind): boolean {
  const { first, last } = selectedLines(view);
  const matcher = kind === "quote" ? /^\s{0,3}>\s?/ : kind === "ordered" ? /^\s*\d+[.)]\s+/ : kind === "unordered" ? /^\s*[-+*]\s+/ : /^\s*[-+*]\s+\[[ xX]\]\s+/;
  const lines = Array.from({ length: last.number - first.number + 1 }, (_, index) => view.state.doc.line(first.number + index));
  const remove = lines.every((line) => matcher.test(line.text));
  const changes = lines.map<ChangeSpec>((line, index) => {
    const match = line.text.match(matcher);
    if (remove && match) return { from: line.from, to: line.from + match[0].length };
    const prefix = kind === "quote" ? "> " : kind === "ordered" ? `${index + 1}. ` : kind === "task" ? "- [ ] " : "- ";
    return { from: line.from, insert: prefix };
  });
  return dispatch(view, changes);
}

export function insertBlock(view: EditorView, kind: "code" | "math"): boolean {
  const range = view.state.selection.main;
  const text = view.state.sliceDoc(range.from, range.to);
  const open = kind === "code" ? "```" : "$$";
  const insert = `${open}\n${text}\n${open}`;
  return dispatch(view, { from: range.from, to: range.to, insert }, range.from + open.length + 1, range.from + open.length + 1 + text.length);
}

export function insertTable(view: EditorView, rows: number, columns: number): boolean {
  rows = Math.min(20, Math.max(1, Math.floor(rows)));
  columns = Math.min(12, Math.max(1, Math.floor(columns)));
  const header = `| ${Array.from({ length: columns }, (_, i) => `列 ${i + 1}`).join(" | ")} |`;
  const divider = `| ${Array.from({ length: columns }, () => "---").join(" | ")} |`;
  const body = Array.from({ length: rows }, () => `| ${Array.from({ length: columns }, () => "").join(" | ")} |`);
  const selection = view.state.selection.main;
  return dispatch(view, { from: selection.from, to: selection.to, insert: [header, divider, ...body].join("\n") });
}

export function selectAll(view: EditorView): boolean {
  view.dispatch({ selection: EditorSelection.single(0, view.state.doc.length) });
  view.focus();
  return true;
}

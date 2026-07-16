import { redo, undo } from "@codemirror/commands";
import {
  StateEffect,
  StateField,
  Transaction,
  type EditorState,
} from "@codemirror/state";
import { type EditorView, WidgetType } from "@codemirror/view";
import { createElement, Table2, Trash2 } from "lucide";
import {
  beginViewComposition,
  endViewComposition,
  runOrDeferWidgetUpdate,
} from "../composition-guard";
import {
  currentWidgetThemeKey,
  fitWidgetContent,
  requestWidgetMeasure,
  stableBlockHeight,
  widgetGeometryKey,
  type WidgetGeometryKeyParts,
  type WidgetGeometryRegistry,
} from "./height-cache";

export type TableAlignment = "left" | "center" | "right" | null;

export interface MarkdownTableCell {
  raw: string;
  text: string;
  from: number;
  to: number;
}

export interface MarkdownTable {
  rows: MarkdownTableCell[][];
  alignments: TableAlignment[];
  lineEnding: string;
}

export interface ActiveTableCell {
  tableFrom: number;
  row: number;
  column: number;
}

export const setActiveTableCellEffect = StateEffect.define<ActiveTableCell | null>({
  map(value, changes) {
    return value
      ? { ...value, tableFrom: changes.mapPos(value.tableFrom, -1) }
      : null;
  },
});

export const activeTableCellField = StateField.define<ActiveTableCell | null>({
  create: () => null,
  update(value, transaction) {
    let next = value && transaction.docChanged
      ? { ...value, tableFrom: transaction.changes.mapPos(value.tableFrom, -1) }
      : value;
    let explicitlySet = false;
    for (const effect of transaction.effects) {
      if (!effect.is(setActiveTableCellEffect)) continue;
      next = effect.value;
      explicitlySet = true;
    }
    if (transaction.selection && !explicitlySet) next = null;
    return next;
  },
});

export function activeTableCellAt(
  state: EditorState,
  tableFrom: number,
): ActiveTableCell | null {
  const active = state.field(activeTableCellField, false);
  return active?.tableFrom === tableFrom ? active : null;
}

type TableAction =
  | "add-row"
  | "insert-row-above"
  | "insert-row-below"
  | "delete-row"
  | "add-column"
  | "insert-column-left"
  | "insert-column-right"
  | "delete-column"
  | "align-left"
  | "align-center"
  | "align-right";

export class TableWidget extends WidgetType {
  private readonly heightEstimate: number;

  constructor(
    readonly source: string,
    readonly sourceFrom: number,
    readonly sourceTo: number,
    readonly themeKey = currentWidgetThemeKey(),
    readonly activeCell: ActiveTableCell | null = null,
    readonly widthBucket = 0,
    readonly geometryRegistry: WidgetGeometryRegistry | null = null,
  ) {
    super();
    this.heightEstimate = this.geometryRegistry?.estimatedHeight(
      this.heightCacheKey,
      Math.max(92, this.source.split(/\r\n|\n|\r/).length * 34 + 52),
    ) ?? Math.max(92, this.source.split(/\r\n|\n|\r/).length * 34 + 52);
  }

  eq(other: TableWidget): boolean {
    return (
      other.source === this.source &&
      other.sourceFrom === this.sourceFrom &&
      other.sourceTo === this.sourceTo &&
      other.themeKey === this.themeKey &&
      other.widthBucket === this.widthBucket &&
      other.heightEstimate === this.heightEstimate &&
      sameActiveCell(other.activeCell, this.activeCell)
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const parsed = parseMarkdownTable(this.source, this.sourceFrom);
    const container = document.createElement("div");
    container.className = "cm-md-table-widget";
    container.dataset.tableFrom = String(this.sourceFrom);
    container.dataset.tableTo = String(this.sourceTo);
    stableBlockHeight(container, this.heightEstimate);
    buildTableDom(view, container, parsed, this.activeCell);
    requestWidgetMeasure(view, container, this.geometryRegistry, this.heightCacheKey, this.geometryParts);
    this.requestActiveCellFocus(view, container);
    return container;
  }

  updateDOM(dom: HTMLElement, view: EditorView): boolean {
    if (!dom.classList.contains("cm-md-table-widget")) return false;
    const parsed = parseMarkdownTable(this.source, this.sourceFrom);
    if (!syncTableDom(dom, parsed, this.sourceFrom, this.sourceTo, this.activeCell)) return false;
    stableBlockHeight(dom, this.heightEstimate);
    const content = dom.querySelector<HTMLElement>(".cm-md-table-scroll");
    if (content) fitWidgetContent(dom, content);
    requestWidgetMeasure(view, dom, this.geometryRegistry, this.heightCacheKey, this.geometryParts);
    this.requestActiveCellFocus(view, dom);
    return true;
  }

  get estimatedHeight(): number {
    return this.heightEstimate;
  }

  private get heightCacheKey(): string {
    return widgetGeometryKey(this.geometryRegistry, this.geometryParts);
  }

  private get geometryParts(): WidgetGeometryKeyParts {
    return {
      kind: "table",
      source: this.source,
      theme: this.themeKey,
      widthBucket: this.widthBucket,
      variant: this.activeCell ? "editing" : "rendered",
    };
  }

  ignoreEvent(): boolean {
    return true;
  }

  private requestActiveCellFocus(view: EditorView, container: HTMLElement): void {
    if (!this.activeCell || this.activeCell.tableFrom !== this.sourceFrom) return;
    const { row, column } = this.activeCell;
    runOrDeferWidgetUpdate(view, () => {
      view.requestMeasure({
        read: () => null,
        write() {
          if (!container.isConnected) return;
          const input = tableCellInput(container, row, column);
          if (!input || document.activeElement === input) return;
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        },
      });
    });
  }
}

export function parseMarkdownTable(source: string, sourceFrom = 0): MarkdownTable {
  const lineEnding = source.includes("\r\n") ? "\r\n" : source.includes("\r") ? "\r" : "\n";
  const lines = source.split(/\r\n|\n|\r/);
  const rows = lines.flatMap((line, index) =>
    index === 1 || line.trim().length === 0
      ? []
      : [
          parseTableRow(
            line,
            sourceFrom + lineOffset(lines, index, lineEnding),
          ),
        ],
  );
  const delimiterLine = lines[1] ?? "";
  const alignments = parseAlignmentRow(delimiterLine);
  const columnCount = Math.max(
    alignments.length,
    ...rows.map((row) => row.length),
    1,
  );
  for (const row of rows) {
    while (row.length < columnCount) {
      const position = row[row.length - 1]?.to ?? sourceFrom;
      row.push({ raw: "", text: "", from: position, to: position });
    }
  }
  while (alignments.length < columnCount) alignments.push(null);
  return { rows, alignments, lineEnding };
}

export function serializeMarkdownTable(table: MarkdownTable): string {
  const columnCount = Math.max(
    table.alignments.length,
    ...table.rows.map((row) => row.length),
    1,
  );
  const rows = normalizedRows(table.rows, columnCount);
  const widths = Array.from({ length: columnCount }, (_, column) =>
    Math.max(
      3,
      ...rows.map((row) => displayWidth(row[column]?.raw.trim() ?? "")),
      delimiterForAlignment(table.alignments[column]).length,
    ),
  );

  const lines: string[] = [];
  lines.push(formatRow(rows[0] ?? emptyRow(columnCount), widths));
  lines.push(formatDelimiterRow(table.alignments, widths));
  for (const row of rows.slice(1)) lines.push(formatRow(row, widths));
  return lines.join(table.lineEnding);
}

export function transformMarkdownTable(
  source: string,
  action: TableAction,
  rowIndex: number,
  columnIndex: number,
): string {
  const table = parseMarkdownTable(source);
  const columnCount = Math.max(table.alignments.length, table.rows[0]?.length ?? 0, 1);
  const targetColumn = clamp(columnIndex, 0, columnCount - 1);
  const targetRow = clamp(rowIndex, 0, Math.max(table.rows.length - 1, 0));

  if (action === "add-row" || action === "insert-row-below") {
    table.rows.splice(targetRow + 1, 0, emptyRow(columnCount));
  } else if (action === "insert-row-above") {
    table.rows.splice(Math.max(1, targetRow), 0, emptyRow(columnCount));
  } else if (action === "delete-row") {
    if (targetRow > 0 && table.rows.length > 2) table.rows.splice(targetRow, 1);
  } else if (action === "add-column" || action === "insert-column-right") {
    for (const row of table.rows) {
      row.splice(targetColumn + 1, 0, { raw: "", text: "", from: 0, to: 0 });
    }
    table.alignments.splice(targetColumn + 1, 0, null);
  } else if (action === "insert-column-left") {
    for (const row of table.rows) {
      row.splice(targetColumn, 0, { raw: "", text: "", from: 0, to: 0 });
    }
    table.alignments.splice(targetColumn, 0, null);
  } else if (action === "delete-column") {
    if (columnCount > 1) {
      for (const row of table.rows) row.splice(targetColumn, 1);
      table.alignments.splice(targetColumn, 1);
    }
  } else if (action === "align-left") {
    table.alignments[targetColumn] = "left";
  } else if (action === "align-center") {
    table.alignments[targetColumn] = "center";
  } else if (action === "align-right") {
    table.alignments[targetColumn] = "right";
  }

  return serializeMarkdownTable(table);
}

function buildTableDom(
  view: EditorView,
  container: HTMLElement,
  parsed: MarkdownTable,
  activeCell: ActiveTableCell | null,
): void {
  const active = activeCell?.tableFrom === Number(container.dataset.tableFrom)
    ? activeCell
    : null;
  if (active) container.append(tableToolbar(view, container, active));

  const table = document.createElement("table");
  const scroll = document.createElement("div");
  scroll.className = "cm-md-table-scroll";
  const header = document.createElement("thead");
  const body = document.createElement("tbody");
  appendRow(view, container, header, parsed.rows[0] ?? [], 0, parsed.alignments, true, active);
  parsed.rows.slice(1).forEach((row, rowIndex) => {
    appendRow(view, container, body, row, rowIndex + 1, parsed.alignments, false, active);
  });
  table.append(header, body);
  scroll.append(table);
  container.append(scroll);
  fitWidgetContent(container, scroll);
}

function syncTableDom(
  container: HTMLElement,
  parsed: MarkdownTable,
  sourceFrom: number,
  sourceTo: number,
  activeCell: ActiveTableCell | null,
): boolean {
  const active = activeCell?.tableFrom === sourceFrom ? activeCell : null;
  if (Boolean(container.querySelector(".cm-md-table-actions")) !== Boolean(active)) return false;
  container.dataset.tableFrom = String(sourceFrom);
  container.dataset.tableTo = String(sourceTo);
  for (let row = 0; row < parsed.rows.length; row += 1) {
    for (let column = 0; column < parsed.rows[row].length; column += 1) {
      const cell = parsed.rows[row][column];
      const element = container.querySelector<HTMLElement>(
        `[data-table-cell-container][data-row-index="${row}"][data-column-index="${column}"]`,
      );
      if (!element) return false;
      const shouldEdit = active?.row === row && active.column === column;
      const input = element.querySelector<HTMLInputElement>("input[data-table-cell]");
      if (Boolean(input) !== shouldEdit) return false;
      if (input) {
        input.dataset.cellFrom = String(cell.from);
        input.dataset.cellTo = String(cell.to);
        if (input.dataset.composing !== "true" && input.value !== cell.text) {
          const start = input.selectionStart;
          const end = input.selectionEnd;
          input.value = cell.text;
          if (document.activeElement === input && start !== null && end !== null) {
            input.setSelectionRange(Math.min(start, input.value.length), Math.min(end, input.value.length));
          }
        }
      } else {
        const rendered = element.querySelector<HTMLElement>(".cm-md-table-cell-rendered");
        if (!rendered) return false;
        renderCellMarkdown(rendered, cell.text);
      }
      element.style.textAlign = parsed.alignments[column] ?? "";
    }
  }
  return true;
}

function appendRow(
  view: EditorView,
  container: HTMLElement,
  parent: HTMLElement,
  row: MarkdownTableCell[],
  rowIndex: number,
  alignments: readonly TableAlignment[],
  header: boolean,
  activeCell: ActiveTableCell | null,
): void {
  const tr = document.createElement("tr");
  row.forEach((cell, columnIndex) => {
    const element = document.createElement(header ? "th" : "td");
    element.dataset.tableCellContainer = "true";
    element.dataset.rowIndex = String(rowIndex);
    element.dataset.columnIndex = String(columnIndex);
    const editing = activeCell?.row === rowIndex && activeCell.column === columnIndex;
    element.append(editing
      ? tableCellEditor(view, container, cell, rowIndex, columnIndex)
      : tableCellRenderer(view, container, cell, rowIndex, columnIndex));
    if (alignments[columnIndex]) element.style.textAlign = alignments[columnIndex]!;
    tr.append(element);
  });
  parent.append(tr);
}

function tableToolbar(
  view: EditorView,
  container: HTMLElement,
  activeCell: ActiveTableCell,
): HTMLElement {
  const toolbar = document.createElement("span");
  toolbar.className = "cm-md-table-actions";
  const adjust = document.createElement("button");
  adjust.type = "button";
  adjust.className = "cm-md-table-adjust-button";
  adjust.title = "调整表格";
  adjust.setAttribute("aria-label", "调整表格");
  adjust.setAttribute("aria-expanded", "false");
  adjust.append(createElement(Table2, { width: 17, height: 17, "aria-hidden": "true" }));
  const menu = document.createElement("span");
  menu.className = "cm-md-table-adjust-menu";
  const entries: Array<[string, TableAction]> = [
    ["上方插入行", "insert-row-above"], ["下方插入行", "insert-row-below"],
    ["左侧插入列", "insert-column-left"], ["右侧插入列", "insert-column-right"],
    ["删除当前行", "delete-row"], ["删除当前列", "delete-column"],
  ];
  for (const [label, action] of entries) {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = label;
    item.dataset.tableAction = action;
    item.addEventListener("mousedown", (event) => {
      if (event.button !== 0 || view.composing) return;
      event.preventDefault();
      event.stopPropagation();
      applyTableAction(view, container, action, activeCell.row, activeCell.column);
    });
    menu.append(item);
  }
  adjust.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const open = menu.classList.toggle("is-open");
    adjust.setAttribute("aria-expanded", String(open));
  });
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "cm-md-table-delete-button";
  remove.title = "删除整表";
  remove.setAttribute("aria-label", "删除整表");
  remove.append(createElement(Trash2, { width: 17, height: 17, "aria-hidden": "true" }));
  remove.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || view.composing) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = tableBounds(container);
    if (bounds) view.dispatch({ changes: { from: bounds.from, to: bounds.to, insert: "" }, userEvent: "delete.table" });
  });
  const left = document.createElement("span");
  left.className = "cm-md-table-adjust";
  left.append(adjust, menu);
  toolbar.append(left, remove);
  return toolbar;
}

function tableCellEditor(
  view: EditorView,
  container: HTMLElement,
  cell: MarkdownTableCell,
  row: number,
  column: number,
): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "text";
  input.value = cell.text;
  input.dataset.tableCell = "true";
  input.dataset.rowIndex = String(row);
  input.dataset.columnIndex = String(column);
  input.dataset.cellFrom = String(cell.from);
  input.dataset.cellTo = String(cell.to);
  input.setAttribute("aria-label", `表格第 ${row + 1} 行第 ${column + 1} 列`);

  input.addEventListener("focus", () => activateTableCell(view, container, row, column));
  input.addEventListener("input", (event) => {
    if (
      input.dataset.composing === "true" ||
      input.dataset.pendingCompositionCommit === "true" ||
      (event instanceof InputEvent && event.isComposing)
    ) {
      return;
    }
    commitTableCell(view, container, row, column, input.value);
  });
  input.addEventListener("compositionstart", () => {
    input.dataset.composing = "true";
    beginViewComposition(view);
  });
  input.addEventListener("compositionend", () => {
    input.dataset.composing = "false";
    input.dataset.pendingCompositionCommit = "true";
    queueMicrotask(() => {
      delete input.dataset.pendingCompositionCommit;
      commitTableCell(view, container, row, column, input.value);
    });
    endViewComposition(view);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Tab" && !view.composing) {
      event.preventDefault();
      event.stopPropagation();
      moveTableCell(view, container, row, column, event.shiftKey ? -1 : 1);
      return;
    }
    if (
      event.key.toLowerCase() === "z" &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) redo(view);
      else undo(view);
    }
  });
  return input;
}

function tableCellRenderer(
  view: EditorView,
  container: HTMLElement,
  cell: MarkdownTableCell,
  row: number,
  column: number,
): HTMLButtonElement {
  const rendered = document.createElement("button");
  rendered.type = "button";
  rendered.className = "cm-md-table-cell-rendered";
  rendered.setAttribute("aria-label", `编辑表格第 ${row + 1} 行第 ${column + 1} 列`);
  renderCellMarkdown(rendered, cell.text);
  rendered.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || view.composing) return;
    event.preventDefault();
    event.stopPropagation();
    activateTableCell(view, container, row, column);
  });
  return rendered;
}

function renderCellMarkdown(parent: HTMLElement, source: string): void {
  parent.replaceChildren();
  const pattern = /(\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)|\*([^*]+)\*|_([^_]+)_)/g;
  let position = 0;
  for (const match of source.matchAll(pattern)) {
    const from = match.index ?? 0;
    if (from > position) parent.append(document.createTextNode(source.slice(position, from)));
    let element: HTMLElement;
    let text: string;
    if (match[2] || match[3]) {
      element = document.createElement("strong");
      text = match[2] ?? match[3];
    } else if (match[4]) {
      element = document.createElement("s");
      text = match[4];
    } else if (match[5]) {
      element = document.createElement("code");
      text = match[5];
    } else if (match[6]) {
      const link = document.createElement("a");
      const href = match[7].trim();
      if (/^(?:https?:|mailto:|#|\/)/i.test(href)) link.href = href;
      element = link;
      text = match[6];
    } else {
      element = document.createElement("em");
      text = match[8] ?? match[9];
    }
    element.textContent = text;
    parent.append(element);
    position = from + match[0].length;
  }
  if (position < source.length) parent.append(document.createTextNode(source.slice(position)));
}

function activateTableCell(
  view: EditorView,
  container: HTMLElement,
  row: number,
  column: number,
): void {
  const bounds = tableBounds(container);
  if (!bounds) return;
  const active = view.state.field(activeTableCellField, false);
  if (
    active?.tableFrom === bounds.from &&
    active.row === row &&
    active.column === column
  ) {
    return;
  }
  view.dispatch({
    effects: setActiveTableCellEffect.of({ tableFrom: bounds.from, row, column }),
    annotations: Transaction.addToHistory.of(false),
  });
}

function commitTableCell(
  view: EditorView,
  container: HTMLElement,
  row: number,
  column: number,
  value: string,
): void {
  if (view.destroyed) return;
  const current = currentTable(view, container);
  const cell = current?.parsed.rows[row]?.[column];
  if (!current || !cell) return;
  const insert = escapeTableCell(value);
  if (view.state.doc.sliceString(cell.from, cell.to) === insert) return;
  view.dispatch({
    changes: { from: cell.from, to: cell.to, insert },
    effects: setActiveTableCellEffect.of({
      tableFrom: current.from,
      row,
      column,
    }),
    userEvent: "input.table-cell",
  });
}

function moveTableCell(
  view: EditorView,
  container: HTMLElement,
  row: number,
  column: number,
  direction: -1 | 1,
): void {
  const current = currentTable(view, container);
  if (!current) return;
  const columnCount = current.parsed.alignments.length;
  const index = row * columnCount + column;
  const nextIndex = index + direction;
  if (nextIndex >= 0 && nextIndex < current.parsed.rows.length * columnCount) {
    const nextRow = Math.floor(nextIndex / columnCount);
    const nextColumn = nextIndex % columnCount;
    activateTableCell(view, container, nextRow, nextColumn);
    tableCellInput(container, nextRow, nextColumn)?.focus();
    return;
  }
  if (direction < 0) return;

  const insert = transformMarkdownTable(
    current.source,
    "add-row",
    current.parsed.rows.length - 1,
    0,
  );
  view.dispatch({
    changes: { from: current.from, to: current.to, insert },
    effects: setActiveTableCellEffect.of({
      tableFrom: current.from,
      row: current.parsed.rows.length,
      column: 0,
    }),
    userEvent: "input.table-row",
  });
}

function applyTableAction(
  view: EditorView,
  container: HTMLElement,
  action: TableAction,
  row: number,
  column: number,
): void {
  const current = currentTable(view, container);
  if (!current) return;
  const insert = transformMarkdownTable(current.source, action, row, column);
  const next = parseMarkdownTable(insert, current.from);
  const targetRow = Math.min(row, Math.max(0, next.rows.length - 1));
  const targetColumn = Math.min(column, Math.max(0, next.alignments.length - 1));
  view.dispatch({
    changes: { from: current.from, to: current.to, insert },
    effects: setActiveTableCellEffect.of({
      tableFrom: current.from,
      row: targetRow,
      column: targetColumn,
    }),
    userEvent: "input.table",
  });
}

function currentTable(
  view: EditorView,
  container: HTMLElement,
): { from: number; to: number; source: string; parsed: MarkdownTable } | null {
  const bounds = tableBounds(container);
  if (!bounds || bounds.to > view.state.doc.length) return null;
  const source = view.state.doc.sliceString(bounds.from, bounds.to);
  return {
    ...bounds,
    source,
    parsed: parseMarkdownTable(source, bounds.from),
  };
}

function tableBounds(container: HTMLElement): { from: number; to: number } | null {
  const from = Number(container.dataset.tableFrom);
  const to = Number(container.dataset.tableTo);
  return Number.isInteger(from) && Number.isInteger(to) ? { from, to } : null;
}

function tableCellInput(
  container: HTMLElement,
  row: number,
  column: number,
): HTMLInputElement | null {
  return container.querySelector<HTMLInputElement>(
    `input[data-table-cell][data-row-index="${row}"][data-column-index="${column}"]`,
  );
}

function escapeTableCell(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}

function sameActiveCell(
  left: ActiveTableCell | null,
  right: ActiveTableCell | null,
): boolean {
  return (
    left?.tableFrom === right?.tableFrom &&
    left?.row === right?.row &&
    left?.column === right?.column
  );
}

function parseTableRow(line: string, absoluteLineFrom: number): MarkdownTableCell[] {
  const cells: MarkdownTableCell[] = [];
  const start = line.trimStart().startsWith("|") ? line.indexOf("|") + 1 : 0;
  let cellStart = start;
  let escaped = false;
  for (let index = start; index <= line.length; index += 1) {
    const char = line[index];
    const atEnd = index === line.length;
    if (!atEnd && char === "\\" && !escaped) {
      escaped = true;
      continue;
    }
    const delimiter = atEnd || (char === "|" && !escaped);
    if (delimiter) {
      const rawCell = line.slice(cellStart, index);
      const leading = rawCell.match(/^\s*/)?.[0].length ?? 0;
      const trailing = rawCell.match(/\s*$/)?.[0].length ?? 0;
      const raw = rawCell.slice(leading, rawCell.length - trailing);
      const from = absoluteLineFrom + cellStart + leading;
      cells.push({
        raw,
        text: raw.replace(/\\\|/g, "|").replace(/\\\\/g, "\\"),
        from,
        to: from + raw.length,
      });
      cellStart = index + 1;
    }
    escaped = false;
  }
  if (cells.length > 1 && cells[cells.length - 1].raw === "" && line.trimEnd().endsWith("|")) {
    cells.pop();
  }
  return cells.length ? cells : [{ raw: "", text: "", from: absoluteLineFrom, to: absoluteLineFrom }];
}

function parseAlignmentRow(line: string): TableAlignment[] {
  return parseTableRow(line).map((cell) => {
    const value = cell.raw.trim();
    const left = value.startsWith(":");
    const right = value.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    if (left) return "left";
    return null;
  });
}

function formatRow(row: readonly MarkdownTableCell[], widths: readonly number[]): string {
  const cells = widths.map((width, column) => ` ${padCell(row[column]?.raw.trim() ?? "", width)} `);
  return `|${cells.join("|")}|`;
}

function formatDelimiterRow(
  alignments: readonly TableAlignment[],
  widths: readonly number[],
): string {
  const cells = widths.map((width, column) =>
    padDelimiter(delimiterForAlignment(alignments[column]), width),
  );
  return `| ${cells.join(" | ")} |`;
}

function delimiterForAlignment(alignment: TableAlignment): string {
  if (alignment === "center") return ":---:";
  if (alignment === "right") return "---:";
  if (alignment === "left") return ":---";
  return "---";
}

function padCell(value: string, width: number): string {
  return `${value}${" ".repeat(Math.max(0, width - displayWidth(value)))}`;
}

function padDelimiter(value: string, width: number): string {
  if (value.endsWith(":") && !value.startsWith(":")) {
    return `${" ".repeat(Math.max(0, width - value.length))}${value}`;
  }
  return `${value}${" ".repeat(Math.max(0, width - value.length))}`;
}

function normalizedRows(
  rows: readonly MarkdownTableCell[][],
  columnCount: number,
): MarkdownTableCell[][] {
  const normalized = rows.length ? rows.map((row) => [...row]) : [emptyRow(columnCount)];
  for (const row of normalized) {
    while (row.length < columnCount) row.push({ raw: "", text: "", from: 0, to: 0 });
  }
  return normalized;
}

function emptyRow(columnCount: number): MarkdownTableCell[] {
  return Array.from({ length: columnCount }, () => ({ raw: "", text: "", from: 0, to: 0 }));
}

function displayWidth(value: string): number {
  return Array.from(value).reduce((width, char) => width + (/[\u2e80-\uffff]/.test(char) ? 2 : 1), 0);
}

function lineOffset(lines: readonly string[], index: number, lineEnding: string): number {
  let offset = 0;
  for (let lineIndex = 0; lineIndex < index; lineIndex += 1) {
    offset += lines[lineIndex].length + lineEnding.length;
  }
  return offset;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
}

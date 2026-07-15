import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";
import type { Command, KeyBinding } from "@codemirror/view";
import { setActiveTableCellEffect } from "../widgets/table";

interface BlockContinuation {
  changes: { from: number; to?: number; insert: string };
  cursor: number;
}

interface FenceCompletion {
  insert: string;
  cursor: number;
}

const LIST_ITEM_PATTERN = /^(\s*)(?:(\d+)([.)])|([-+*]))[ \t]+(?:\[([ xX])\][ \t]+)?(.*)$/;
const QUOTE_PATTERN = /^(\s*(?:>[ \t]?)+)(.*)$/;
const OPENING_FENCE_PATTERN = /^(\s*)```[ \t]*([\w.+#-]+)?[ \t]*$/;
const TABLE_DRAFT_PATTERN = /^(\s{0,3})(\|(?:[ \t]*\|)+)[ \t]*$/;

interface TableDraft {
  from: number;
  to: number;
  indent: string;
  columns: number;
  trailingBreakLength: number;
}

function wrapSelection(prefix: string, suffix = prefix): Command {
  return (view) => {
    if (view.composing) return false;
    const transaction = wrapSelectionTransaction(view.state, prefix, suffix);
    view.dispatch(transaction);
    return true;
  };
}

export function wrapSelectionTransaction(
  state: EditorState,
  prefix: string,
  suffix: string,
): TransactionSpec {
  const transaction = state.changeByRange((range) => {
    const selected = state.doc.sliceString(range.from, range.to);
    const start = range.from + prefix.length;
    const end = start + selected.length;
    const preserveDirection = range.anchor > range.head;

    return {
      changes: {
        from: range.from,
        to: range.to,
        insert: `${prefix}${selected}${suffix}`,
      },
      range: EditorSelection.range(
        preserveDirection ? end : start,
        preserveDirection ? start : end,
      ),
    };
  });

  return {
    ...transaction,
    scrollIntoView: true,
    userEvent: "input.format",
  };
}

function blockContinuationAt(
  state: EditorState,
  position: number,
): BlockContinuation | null {
  const line = state.doc.lineAt(position);
  let body = line.text;
  let bodyOffset = 0;
  let quotePrefix = "";
  const quoteMatch = QUOTE_PATTERN.exec(body);

  if (quoteMatch) {
    quotePrefix = quoteMatch[1];
    bodyOffset = quotePrefix.length;
    body = quoteMatch[2];
  }

  const listMatch = LIST_ITEM_PATTERN.exec(body);
  if (listMatch) {
    const content = listMatch[6];
    const contentStart = line.to - content.length;
    if (position < contentStart) return null;

    if (content.trim().length === 0) {
      const removeFrom = line.from + bodyOffset;
      return {
        changes: { from: removeFrom, to: contentStart, insert: "" },
        cursor: removeFrom,
      };
    }

    const marker = listMatch[2]
      ? `${Number(listMatch[2]) + 1}${listMatch[3]}`
      : listMatch[4];
    const taskPrefix = listMatch[5] === undefined ? "" : "[ ] ";
    const insert = `\n${quotePrefix}${listMatch[1]}${marker} ${taskPrefix}`;
    return {
      changes: { from: position, insert },
      cursor: position + insert.length,
    };
  }

  if (!quoteMatch) return null;
  const content = quoteMatch[2];
  const contentStart = line.to - content.length;
  if (position < contentStart) return null;

  if (content.trim().length === 0) {
    return {
      changes: { from: line.from, to: contentStart, insert: "" },
      cursor: line.from,
    };
  }

  const insert = `\n${quotePrefix}`;
  return {
    changes: { from: position, insert },
    cursor: position + insert.length,
  };
}

export function continueMarkdownBlockTransaction(
  state: EditorState,
): TransactionSpec | null {
  if (
    state.selection.ranges.some(
      (range) => !range.empty || blockContinuationAt(state, range.head) === null,
    )
  ) {
    return null;
  }

  const transaction = state.changeByRange((range) => {
    const continuation = blockContinuationAt(state, range.head);
    if (!continuation) return { range };
    return {
      changes: continuation.changes,
      range: EditorSelection.cursor(continuation.cursor),
    };
  });

  return {
    ...transaction,
    scrollIntoView: true,
    userEvent: "input.list-continue",
  };
}

function fenceCompletionAt(
  state: EditorState,
  position: number,
): FenceCompletion | null {
  const line = state.doc.lineAt(position);
  if (position !== line.to) return null;
  const match = OPENING_FENCE_PATTERN.exec(line.text);
  if (!match) return null;

  const indent = match[1];
  const insert = `\n${indent}\n${indent}\`\`\``;
  return { insert, cursor: position + 1 + indent.length };
}

export function completeFencedCodeTransaction(
  state: EditorState,
): TransactionSpec | null {
  if (
    state.selection.ranges.some(
      (range) => !range.empty || fenceCompletionAt(state, range.head) === null,
    )
  ) {
    return null;
  }

  const transaction = state.changeByRange((range) => {
    const completion = fenceCompletionAt(state, range.head);
    if (!completion) return { range };
    return {
      changes: { from: range.head, insert: completion.insert },
      range: EditorSelection.cursor(completion.cursor),
    };
  });

  return {
    ...transaction,
    scrollIntoView: true,
    userEvent: "input.code-fence",
  };
}

export function createMarkdownTableTransaction(
  state: EditorState,
): TransactionSpec | null {
  const drafts = state.selection.ranges.map((range) => tableDraftAt(state, range));
  if (drafts.some((draft) => draft === null)) return null;
  const mainDraft = drafts[state.selection.mainIndex]!;
  const transaction = state.changeByRange((range) => {
    const draft = tableDraftAt(state, range)!;
    const row = `${draft.indent}|${Array.from({ length: draft.columns }, () => "   ").join("|")}|`;
    const delimiter = `${draft.indent}|${Array.from(
      { length: draft.columns },
      () => " --- ",
    ).join("|")}|`;
    const table = [row, delimiter, row].join(state.lineBreak);
    const suffix = draft.trailingBreakLength === 0 ? state.lineBreak : "";
    const insert = `${table}${suffix}`;
    return {
      changes: { from: draft.from, to: draft.to, insert },
      range: EditorSelection.cursor(
        draft.from + insert.length + draft.trailingBreakLength,
      ),
    };
  });
  const tableFrom = transaction.changes.mapPos(mainDraft.from, -1);

  return {
    ...transaction,
    effects: setActiveTableCellEffect.of({ tableFrom, row: 0, column: 0 }),
    scrollIntoView: true,
    userEvent: "input.table-create",
  };
}

function tableDraftAt(state: EditorState, range: typeof state.selection.main): TableDraft | null {
  if (!range.empty) return null;
  const line = state.doc.lineAt(range.head);
  if (range.head !== line.to) return null;
  const match = TABLE_DRAFT_PATTERN.exec(line.text);
  if (!match) return null;
  const pipeCount = [...match[2]].filter((character) => character === "|").length;
  if (pipeCount < 2) return null;
  return {
    from: line.from,
    to: line.to,
    indent: match[1],
    columns: pipeCount - 1,
    trailingBreakLength: line.to < state.doc.length ? state.lineBreak.length : 0,
  };
}

const completeFencedCode: Command = (view) => {
  if (view.composing) return false;
  const transaction = completeFencedCodeTransaction(view.state);
  if (!transaction) return false;
  view.dispatch(transaction);
  return true;
};

const continueMarkdownBlock: Command = (view) => {
  if (view.composing) return false;
  const transaction = continueMarkdownBlockTransaction(view.state);
  if (!transaction) return false;
  view.dispatch(transaction);
  return true;
};

const createMarkdownTable: Command = (view) => {
  if (view.composing) return false;
  const transaction = createMarkdownTableTransaction(view.state);
  if (!transaction) return false;
  view.dispatch(transaction);
  return true;
};

export const tableCreationKeymap: readonly KeyBinding[] = [
  { key: "Enter", run: createMarkdownTable },
];

export const typoraCommandKeymap: readonly KeyBinding[] = [
  { key: "Enter", run: completeFencedCode },
  { key: "Enter", run: continueMarkdownBlock },
  { key: "Mod-b", run: wrapSelection("**") },
  { key: "Mod-i", run: wrapSelection("*") },
  { key: "Mod-k", run: wrapSelection("[", "](https://)") },
];

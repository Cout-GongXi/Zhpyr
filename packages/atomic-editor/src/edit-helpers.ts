import { syntaxTree } from '@codemirror/language';
import { Prec, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';

// Resolve the ambiguity between an emphasis opener and an unordered-list
// marker. A lone `*` still auto-pairs so italic/bold typing keeps its current
// ergonomics. Once the next input is a space at a whitespace-only line
// prefix, the intent is unambiguously a list marker: consume the auto-added
// closer so `*|*` becomes `* |` before item text is entered.
export const startAsteriskList = Prec.highest(
  EditorView.inputHandler.of(startAsteriskListInput),
);

export function startAsteriskListInput(
  view: EditorView,
  from: number,
  to: number,
  text: string,
): boolean {
  if (text !== ' ' || from !== to) return false;

  const { state } = view;
  if (state.selection.ranges.length !== 1 || !state.selection.main.empty) {
    return false;
  }
  const line = state.doc.lineAt(from);
  const before = state.doc.sliceString(line.from, from);
  // Besides plain/nested list indentation, allow one or more CommonMark
  // blockquote prefixes (`> * `, `> > * `). Other prose before the star
  // remains emphasis and falls through untouched.
  if (!/^(?:[ \t]{0,3}>[ \t]?)*[ \t]*\*$/.test(before)) return false;
  if (state.doc.sliceString(from, from + 1) !== '*') return false;

  // Four-space indented and fenced code can legitimately begin with `* `.
  // Do not reinterpret those literal characters as a Markdown list marker.
  for (
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, -1);
    node;
    node = node.parent
  ) {
    if (node.name === 'CodeBlock' || node.name === 'FencedCode') return false;
  }

  view.dispatch({
    changes: { from, to: from + 1, insert: ' ' },
    selection: { anchor: from + 1 },
  });
  return true;
}
// Obsidian-style extension of emphasis pairs.
//
// Problem: CM6's built-in `closeBrackets()` handles single-char pairs
// well (type `*`, get `*|*`). Typing a second `*` with the cursor
// between them is treated as "step through the closer" and produces
// `**|` — which means writing bold (`**foo**`) is a 5-keystroke dance
// (star, star-step, content, star-new-pair, star-step).
//
// This handler fires when the user types `*` (or `_`) with the cursor
// sitting exactly between two matching characters — an empty pair
// that closeBrackets just inserted. Instead of stepping through, we
// extend the pair: `*|*` becomes `**|**`, ready for bold content. All
// other cases fall through to closeBrackets.
//
// Runs at Prec.high so it beats closeBrackets' input handler when
// both want to act on the keystroke.
export const extendEmphasisPair = Prec.high(
  EditorView.inputHandler.of((view, from, to, text) => {
    if (text !== '*' && text !== '_') return false;
    const { state } = view;
    const sel = state.selection.main;
    if (!sel.empty || from !== to) return false;

    const before = state.doc.sliceString(Math.max(0, from - 1), from);
    const after = state.doc.sliceString(
      from,
      Math.min(state.doc.length, from + 1),
    );
    if (before !== text || after !== text) return false;

    view.dispatch({
      changes: { from, insert: text + text },
      selection: { anchor: from + 1 },
    });
    return true;
  }),
);

// Auto-close markdown code fences.
//
// When the user completes an opening fence at the start of a line:
//
//   ```|
//
// immediately insert the matching closing fence below:
//
//   ```|
//   ```
//
// The cursor deliberately stays after the opening marker, not inside
// the block, so the user can still type an info string (`ts`, `rust`,
// etc.) and then press Enter into the fenced body. If the cursor is
// already inside an open fenced block, we do nothing — in that context
// typing ``` is likely the user's manual closing fence.
export const autoCloseCodeFence: Extension = [
  Prec.highest(EditorView.inputHandler.of(autoCloseCodeFenceInput)),
  Prec.highest(keymap.of([{ key: 'Enter', run: completePendingCodeFence }])),
];

export function autoCloseCodeFenceInput(
  view: EditorView,
  from: number,
  to: number,
  text: string,
): boolean {
  if (text !== '`' || from !== to) return false;

  const { state } = view;
  const line = state.doc.lineAt(from);
  const before = state.doc.sliceString(line.from, from);
  const after = state.doc.sliceString(from, line.to);
  const match = before.match(/^(\s{0,3})``$/);
  if (!match) return false;
  if (after !== '' && after !== '`') return false;
  for (
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, -1);
    node;
    node = node.parent
  ) {
    if (
      node.name === 'FencedCode' &&
      state.doc.lineAt(node.from).number < line.number
    ) {
      return false;
    }
  }

  const indent = match[1];
  const replaceTo = after === '`' ? from + 1 : from;
  const insert = '`\n' + indent + '```';
  view.dispatch({
    changes: { from, to: replaceTo, insert },
    selection: { anchor: from + 1 },
  });
  return true;
}

export function completePendingCodeFence(view: EditorView): boolean {
  const selection = view.state.selection.main;
  if (!selection.empty) return false;
  const opening = view.state.doc.lineAt(selection.head);
  if (selection.head !== opening.to || opening.number >= view.state.doc.lines) return false;
  const match = opening.text.match(/^(\s{0,3})(`{3,})(.*)$/);
  if (!match) return false;
  const closing = view.state.doc.line(opening.number + 1);
  const closingMatch = closing.text.match(/^(\s{0,3})(`{3,})\s*$/);
  if (
    !closingMatch ||
    closingMatch[1] !== match[1] ||
    closingMatch[2].length < match[2].length
  ) return false;

  view.dispatch({
    changes: { from: closing.from, insert: `${match[1]}\n` },
    selection: { anchor: closing.from + match[1].length },
    userEvent: 'input',
  });
  return true;
}

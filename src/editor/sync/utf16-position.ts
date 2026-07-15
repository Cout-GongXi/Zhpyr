import type { Text } from "@codemirror/state";

export interface Utf16Position {
  line: number;
  column: number;
}

/** CodeMirror positions and JS string lengths are UTF-16 code units. */
export function offsetToUtf16Position(doc: Text, offset: number): Utf16Position {
  const line = doc.lineAt(offset);
  return {
    line: line.number - 1,
    column: offset - line.from,
  };
}

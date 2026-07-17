import { EditorSelection, StateField, type ChangeDesc, type EditorState, type Text } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { parser as markdownParser } from "@lezer/markdown";

export interface AtomicOutlineItem {
  id: string;
  level: number;
  title: string;
  from: number;
  to: number;
}

export interface AtomicFootnoteEntry {
  label: string;
  key: string;
  from: number;
  to: number;
}

export interface AtomicDocumentIndex {
  outline: readonly AtomicOutlineItem[];
  footnoteReferences: readonly AtomicFootnoteEntry[];
  footnoteDefinitions: readonly AtomicFootnoteEntry[];
  duplicateFootnoteKeys: ReadonlySet<string>;
}

export interface AtomicOutlineSnapshot {
  items: readonly AtomicOutlineItem[];
  activeId: string | null;
}

interface PositionRange {
  from: number;
  to: number;
}

interface FenceMarker extends PositionRange {
  marker: "`" | "~";
  size: number;
}

interface InternalDocumentIndex extends AtomicDocumentIndex {
  fenceMarkers: readonly FenceMarker[];
}

const ATX_HEADING = /^[ ]{0,3}(#{1,6})(?:[\t ]+|$)(.*)$/;
const SETEXT_HEADING = /^[ ]{0,3}(=+|-+)[\t ]*$/;
const FOOTNOTE_DEFINITION = /^[\t ]{0,3}\[\^([^\]\n]+)\]:/;
const FOOTNOTE_REFERENCE = /\[\^([^\]\n]+)\]/g;
const FENCE_MARKER = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/;

function isSetextHeading(source: string): boolean {
  const tree = markdownParser.parse(source);
  let found = false;
  tree.iterate({
    enter(node) {
      if (node.name === "SetextHeading1" || node.name === "SetextHeading2") found = true;
    },
  });
  return found;
}

export const atomicDocumentIndexField = StateField.define<InternalDocumentIndex>({
  create(state) {
    return scanDocumentRange(state.doc, 0, state.doc.length, null);
  },
  update(index, transaction) {
    if (!transaction.docChanged) return index;
    return updateDocumentIndex(
      index,
      transaction.startState.doc,
      transaction.state.doc,
      transaction.changes,
    );
  },
});

export function atomicOutlineObserver(
  onChange: (snapshot: AtomicOutlineSnapshot) => void,
) {
  return ViewPlugin.fromClass(class {
    private index: AtomicDocumentIndex;
    private activeId: string | null = null;

    constructor(private readonly view: EditorView) {
      this.index = view.state.field(atomicDocumentIndexField);
      this.publish(true);
    }

    update(update: ViewUpdate): void {
      const index = update.state.field(atomicDocumentIndexField);
      const indexChanged = index !== this.index;
      this.index = index;
      if (indexChanged || update.selectionSet || update.viewportChanged) this.publish(indexChanged);
    }

    private publish(force: boolean): void {
      const activeId = activeOutlineId(this.index.outline, this.view.state.selection.main.head);
      if (!force && activeId === this.activeId) return;
      this.activeId = activeId;
      onChange({ items: this.index.outline, activeId });
    }
  });
}

export function scrollToAtomicOutlineItem(
  view: EditorView,
  item: Pick<AtomicOutlineItem, "from">,
): void {
  const position = Math.min(Math.max(0, item.from), view.state.doc.length);
  view.dispatch({
    selection: EditorSelection.cursor(position),
    effects: EditorView.scrollIntoView(position, { y: "start" }),
    userEvent: "select.atomic-outline",
  });
  view.focus();
}

export function atomicDocumentIndex(state: EditorState): AtomicDocumentIndex {
  return state.field(atomicDocumentIndexField);
}

function updateDocumentIndex(
  index: InternalDocumentIndex,
  oldDoc: Text,
  newDoc: Text,
  changes: ChangeDesc,
): InternalDocumentIndex {
  const oldRanges: PositionRange[] = [];
  const newRanges: PositionRange[] = [];
  changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    oldRanges.push(expandToLines(oldDoc, fromA, toA));
    newRanges.push(expandToLines(newDoc, fromB, toB));
  });
  const mergedOld = mergeRanges(oldRanges);
  const mergedNew = mergeRanges(newRanges);
  const mappedFenceMarkers = mapUnchanged(
    index.fenceMarkers,
    mergedOld,
    changes,
    mapFenceMarker,
  );
  const rescanned: InternalDocumentIndex[] = [];
  for (const range of mergedNew) {
    const openFence = openFenceAt(mappedFenceMarkers, range.from);
    rescanned.push(scanDocumentRange(newDoc, range.from, range.to, openFence));
  }
  const oldChangedFences = index.fenceMarkers.filter((entry) => overlaps(entry, mergedOld));
  const newChangedFences = rescanned.flatMap((entry) => entry.fenceMarkers);
  if (fenceSignature(oldChangedFences) !== fenceSignature(newChangedFences)) {
    return scanDocumentRange(newDoc, 0, newDoc.length, null);
  }

  const outline = mergeEntries(
    mapUnchanged(index.outline, mergedOld, changes, mapOutlineItem),
    rescanned.flatMap((entry) => entry.outline),
  );
  const footnoteReferences = mergeEntries(
    mapUnchanged(index.footnoteReferences, mergedOld, changes, mapFootnoteEntry),
    rescanned.flatMap((entry) => entry.footnoteReferences),
  );
  const footnoteDefinitions = mergeEntries(
    mapUnchanged(index.footnoteDefinitions, mergedOld, changes, mapFootnoteEntry),
    rescanned.flatMap((entry) => entry.footnoteDefinitions),
  );
  const fenceMarkers = mergeEntries(
    mappedFenceMarkers,
    rescanned.flatMap((entry) => entry.fenceMarkers),
  );
  return {
    outline,
    footnoteReferences,
    footnoteDefinitions,
    duplicateFootnoteKeys: duplicateKeys(footnoteDefinitions),
    fenceMarkers,
  };
}

function scanDocumentRange(
  doc: Text,
  from: number,
  to: number,
  initialFence: Pick<FenceMarker, "marker" | "size"> | null,
): InternalDocumentIndex {
  const outline: AtomicOutlineItem[] = [];
  const footnoteReferences: AtomicFootnoteEntry[] = [];
  const footnoteDefinitions: AtomicFootnoteEntry[] = [];
  const fenceMarkers: FenceMarker[] = [];
  let openFence = initialFence;
  const firstLine = doc.lineAt(Math.min(from, doc.length)).number;
  const lastLine = doc.lineAt(Math.min(to, doc.length)).number;
  for (let number = firstLine; number <= lastLine; number += 1) {
    const line = doc.line(number);
    const fence = FENCE_MARKER.exec(line.text);
    if (fence) {
      const marker = fence[1][0] as FenceMarker["marker"];
      const size = fence[1].length;
      const tail = fence[2];
      const closesFence = openFence?.marker === marker &&
        size >= openFence.size && tail.trim() === "";
      if (!openFence && !(marker === "`" && tail.includes("`"))) {
        fenceMarkers.push({ from: line.from, to: line.to, marker, size });
        openFence = { marker, size };
        continue;
      }
      if (closesFence) {
        fenceMarkers.push({ from: line.from, to: line.to, marker, size });
        openFence = null;
      }
      if (openFence || closesFence) continue;
    }
    if (openFence || /^(?: {4}|\t)/.test(line.text)) continue;
    const atx = ATX_HEADING.exec(line.text);
    if (atx) {
      outline.push({
        id: headingId(line.from, atx[1].length),
        level: atx[1].length,
        title: cleanHeadingTitle(atx[2]),
        from: line.from,
        to: line.to,
      });
    } else if (number < doc.lines) {
      const underline = doc.line(number + 1);
      const setext = SETEXT_HEADING.exec(underline.text);
      if (setext && line.text.trim() && isSetextHeading(`${line.text}\n${underline.text}`)) {
        const level = setext[1][0] === "=" ? 1 : 2;
        outline.push({
          id: headingId(line.from, level),
          level,
          title: cleanHeadingTitle(line.text),
          from: line.from,
          to: underline.to,
        });
      }
    }

    const definition = FOOTNOTE_DEFINITION.exec(line.text);
    let definitionFrom = -1;
    let definitionTo = -1;
    if (definition) {
      definitionFrom = line.from + definition.index;
      definitionTo = definitionFrom + definition[0].length;
      footnoteDefinitions.push({
        label: definition[1],
        key: normalizeFootnoteLabel(definition[1]),
        from: definitionFrom,
        to: definitionTo,
      });
    }

    FOOTNOTE_REFERENCE.lastIndex = 0;
    const codeSpans = inlineCodeSpans(line.text);
    let reference: RegExpExecArray | null;
    while ((reference = FOOTNOTE_REFERENCE.exec(line.text))) {
      if (
        isEscaped(line.text, reference.index) ||
        codeSpans.some((range) => reference!.index >= range.from && reference!.index < range.to)
      ) continue;
      const entryFrom = line.from + reference.index;
      const entryTo = entryFrom + reference[0].length;
      if (entryFrom === definitionFrom && entryTo < definitionTo) continue;
      footnoteReferences.push({
        label: reference[1],
        key: normalizeFootnoteLabel(reference[1]),
        from: entryFrom,
        to: entryTo,
      });
    }
  }

  return {
    outline: deduplicate(outline),
    footnoteReferences: deduplicate(footnoteReferences),
    footnoteDefinitions: deduplicate(footnoteDefinitions),
    duplicateFootnoteKeys: duplicateKeys(footnoteDefinitions),
    fenceMarkers,
  };
}

function expandToLines(doc: Text, from: number, to: number): PositionRange {
  const first = Math.max(1, doc.lineAt(Math.min(from, doc.length)).number - 1);
  const last = Math.min(doc.lines, doc.lineAt(Math.min(to, doc.length)).number + 1);
  return { from: doc.line(first).from, to: doc.line(last).to };
}

function mergeRanges(ranges: PositionRange[]): PositionRange[] {
  const sorted = ranges.sort((a, b) => a.from - b.from);
  const merged: PositionRange[] = [];
  for (const range of sorted) {
    const previous = merged.at(-1);
    if (!previous || range.from > previous.to + 1) merged.push({ ...range });
    else previous.to = Math.max(previous.to, range.to);
  }
  return merged;
}

function overlaps(entry: PositionRange, ranges: readonly PositionRange[]): boolean {
  return ranges.some((range) => entry.from <= range.to && entry.to >= range.from);
}

function mapUnchanged<T extends PositionRange>(
  entries: readonly T[],
  changedRanges: readonly PositionRange[],
  changes: ChangeDesc,
  map: (entry: T, changes: ChangeDesc) => T,
): T[] {
  return entries.filter((entry) => !overlaps(entry, changedRanges)).map((entry) => map(entry, changes));
}

function mapOutlineItem(item: AtomicOutlineItem, changes: ChangeDesc): AtomicOutlineItem {
  const from = changes.mapPos(item.from, 1);
  return { ...item, id: headingId(from, item.level), from, to: changes.mapPos(item.to, -1) };
}

function mapFootnoteEntry(entry: AtomicFootnoteEntry, changes: ChangeDesc): AtomicFootnoteEntry {
  return { ...entry, from: changes.mapPos(entry.from, 1), to: changes.mapPos(entry.to, -1) };
}

function mapFenceMarker(entry: FenceMarker, changes: ChangeDesc): FenceMarker {
  return { ...entry, from: changes.mapPos(entry.from, 1), to: changes.mapPos(entry.to, -1) };
}

function mergeEntries<T extends PositionRange>(unchanged: T[], rescanned: readonly T[]): T[] {
  return deduplicate([...unchanged, ...rescanned]);
}

function deduplicate<T extends PositionRange>(entries: T[]): T[] {
  entries.sort((a, b) => a.from - b.from || a.to - b.to);
  return entries.filter((entry, index) => {
    const previous = entries[index - 1];
    return !previous || previous.from !== entry.from || previous.to !== entry.to;
  });
}

function duplicateKeys(definitions: readonly AtomicFootnoteEntry[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const definition of definitions) {
    if (seen.has(definition.key)) duplicates.add(definition.key);
    seen.add(definition.key);
  }
  return duplicates;
}

function openFenceAt(
  markers: readonly FenceMarker[],
  position: number,
): Pick<FenceMarker, "marker" | "size"> | null {
  let open: Pick<FenceMarker, "marker" | "size"> | null = null;
  for (const marker of markers) {
    if (marker.from >= position) break;
    if (!open) open = marker;
    else if (open.marker === marker.marker && marker.size >= open.size) open = null;
  }
  return open;
}

function fenceSignature(markers: readonly FenceMarker[]): string {
  return markers.map((entry) => `${entry.marker}${entry.size}`).join("|");
}

function activeOutlineId(items: readonly AtomicOutlineItem[], position: number): string | null {
  let active: AtomicOutlineItem | undefined;
  for (const item of items) {
    if (item.from > position) break;
    active = item;
  }
  return active?.id ?? null;
}

function headingId(from: number, level: number): string {
  return `heading:${from}:${level}`;
}

function cleanHeadingTitle(source: string): string {
  const title = source
    .replace(/[\t ]+#+[\t ]*$/, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .trim();
  return title || "Untitled heading";
}

export function normalizeFootnoteLabel(label: string): string {
  return label.trim().replace(/[\t\n\r ]+/g, " ").toLocaleLowerCase();
}

function inlineCodeSpans(source: string): PositionRange[] {
  const spans: PositionRange[] = [];
  for (let from = 0; from < source.length;) {
    if (source[from] !== "`") {
      from += 1;
      continue;
    }
    let openerTo = from + 1;
    while (source[openerTo] === "`") openerTo += 1;
    const size = openerTo - from;
    let cursor = openerTo;
    let closed = false;
    while (cursor < source.length) {
      const next = source.indexOf("`", cursor);
      if (next < 0) break;
      let closeTo = next + 1;
      while (source[closeTo] === "`") closeTo += 1;
      if (closeTo - next === size) {
        spans.push({ from, to: closeTo });
        from = closeTo;
        closed = true;
        break;
      }
      cursor = closeTo;
    }
    if (!closed) from = openerTo;
  }
  return spans;
}

function isEscaped(source: string, position: number): boolean {
  let slashes = 0;
  for (let cursor = position - 1; cursor >= 0 && source[cursor] === "\\"; cursor -= 1) {
    slashes += 1;
  }
  return slashes % 2 === 1;
}

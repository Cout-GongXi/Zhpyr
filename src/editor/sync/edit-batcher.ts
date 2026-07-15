import type { ChangeSet, EditorState } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";
import { offsetToUtf16Position } from "./utf16-position";
import type { TextEdit } from "./types";

export interface EditBatcherOptions {
  initialRevision?: number;
  delayMs?: number;
  send: (edits: TextEdit[]) => Promise<void>;
  onError?: (error: unknown) => void;
}

export class EditBatcher {
  private revision: number;
  private readonly delayMs: number;
  private readonly send: (edits: TextEdit[]) => Promise<void>;
  private readonly onError?: (error: unknown) => void;
  private pending: TextEdit[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> = Promise.resolve();
  private failure: unknown;

  constructor(options: EditBatcherOptions) {
    this.revision = options.initialRevision ?? 0;
    this.delayMs = options.delayMs ?? 32;
    this.send = options.send;
    this.onError = options.onError;
  }

  push(update: ViewUpdate): void {
    if (!update.docChanged) return;
    const revision = ++this.revision;
    this.pending.push(...changesToTextEdits(update.startState, update.changes, revision));

    this.schedule();
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.pending.length === 0) return this.inFlight;

    const edits = this.pending;
    this.pending = [];
    this.inFlight = this.inFlight
      .then(async () => {
        await this.send(edits);
        this.failure = undefined;
      })
      .catch((error: unknown) => {
        this.pending = [...edits, ...this.pending];
        this.failure = error;
        this.onError?.(error);
      });
    await this.inFlight;
    if (this.failure) throw this.failure;
  }

  private schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush().catch(() => {
        // The failure is retained with its edits and is surfaced by the next
        // explicit flush (for example before save).
      });
    }, this.delayMs);
  }
}

export function changesToTextEdits(
  startState: EditorState,
  changes: ChangeSet,
  revision: number,
): TextEdit[] {
  const edits: TextEdit[] = [];
  changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const from = offsetToUtf16Position(startState.doc, fromA);
    const to = offsetToUtf16Position(startState.doc, toA);
    edits.push({
      fromLine: from.line,
      fromUtf16Column: from.column,
      toLine: to.line,
      toUtf16Column: to.column,
      insert: inserted.sliceString(0),
      revision,
    });
  });
  return edits;
}

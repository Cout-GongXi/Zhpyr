import { Annotation, Transaction } from "@codemirror/state";

/** Marks streamed document content so it never enters history or Rope sync. */
export const documentLoad = Annotation.define<boolean>();

/** Shared annotation for UI, layout, and configuration-only transactions. */
export const withoutHistory = Transaction.addToHistory.of(false);

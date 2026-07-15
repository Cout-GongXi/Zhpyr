import { EditorState } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";
import { EditBatcher } from "../src/editor/sync/edit-batcher";
import { applyWithRevisionRecovery } from "../src/editor/sync/tauri-sync";
import type { TextEdit } from "../src/editor/sync/types";

function updateFrom(state: EditorState, from: number, insert: string): ViewUpdate {
  const transaction = state.update({ changes: { from, insert } });
  return {
    docChanged: true,
    startState: state,
    changes: transaction.changes,
  } as ViewUpdate;
}

describe("EditBatcher", () => {
  it("coalesces transactions while preserving their revision boundaries", async () => {
    const sent: TextEdit[][] = [];
    const batcher = new EditBatcher({
      initialRevision: 4,
      delayMs: 10_000,
      async send(edits) {
        sent.push(edits);
      },
    });
    const firstState = EditorState.create({ doc: "中文" });
    const firstUpdate = updateFrom(firstState, 2, "😀");
    const secondState = firstState.update({ changes: firstUpdate.changes }).state;

    batcher.push(firstUpdate);
    batcher.push(updateFrom(secondState, 4, "!"));
    await batcher.flush();

    expect(sent).toHaveLength(1);
    expect(sent[0].map((edit) => edit.revision)).toEqual([5, 6]);
    expect(sent[0][0].fromUtf16Column).toBe(2);
    expect(sent[0][1].fromUtf16Column).toBe(4);
  });

  it("retains a failed batch and retries it on the next explicit flush", async () => {
    let attempts = 0;
    const batcher = new EditBatcher({
      delayMs: 10_000,
      async send() {
        attempts += 1;
        if (attempts === 1) throw new Error("offline");
      },
    });
    batcher.push(updateFrom(EditorState.create({ doc: "a" }), 1, "b"));

    await expect(batcher.flush()).rejects.toThrow("offline");
    await expect(batcher.flush()).resolves.toBeUndefined();
    expect(attempts).toBe(2);
  });
});

describe("revision recovery", () => {
  const edits: TextEdit[] = [
    {
      fromLine: 0,
      fromUtf16Column: 0,
      toLine: 0,
      toUtf16Column: 0,
      insert: "a",
      revision: 1,
    },
    {
      fromLine: 0,
      fromUtf16Column: 1,
      toLine: 0,
      toUtf16Column: 1,
      insert: "b",
      revision: 2,
    },
  ];

  it("replays only unacknowledged revisions from a partial batch", async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
    let applyCalls = 0;
    const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
      calls.push({ command, args });
      if (command === "apply_text_edits" && applyCalls++ === 0) throw new Error("lost response");
      if (command === "get_document_snapshot") return { revision: 1, chars: 1, lines: 1 };
      return 2;
    });

    await applyWithRevisionRecovery(invoke, "doc", edits);
    const replay = calls.filter((call) => call.command === "apply_text_edits")[1];
    expect(replay.args?.edits).toEqual([edits[1]]);
  });

  it("accepts a batch whose response was lost after full commit", async () => {
    const invoke = vi.fn(async (command: string) => {
      if (command === "apply_text_edits") throw new Error("lost response");
      return { revision: 2, chars: 2, lines: 1 };
    });
    await expect(applyWithRevisionRecovery(invoke, "doc", edits)).resolves.toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});

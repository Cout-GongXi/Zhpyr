import { describe, expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";
import {
  beginViewComposition,
  CompositionGuard,
  endViewComposition,
  runOrDeferWidgetUpdate,
} from "../src/editor/typora-mode/composition-guard";

describe("CompositionGuard", () => {
  it("freezes rendering from compositionstart through compositionend", () => {
    const guard = new CompositionGuard();
    expect(guard.isActive()).toBe(false);
    guard.start();
    expect(guard.isActive()).toBe(true);
    guard.update();
    expect(guard.isActive()).toBe(true);
    guard.end();
    expect(guard.isActive()).toBe(false);
  });

  it("also respects the browser composing flag", () => {
    const guard = new CompositionGuard();
    expect(guard.isActive(true)).toBe(true);
  });

  it("defers widget DOM work until composition has ended", async () => {
    const requestMeasure = vi.fn();
    const view = {
      composing: false,
      destroyed: false,
      requestMeasure,
    } as unknown as EditorView;
    const updates: string[] = [];

    beginViewComposition(view);
    runOrDeferWidgetUpdate(view, () => {
      updates.push("render");
      view.requestMeasure();
    });
    expect(updates).toEqual([]);
    expect(requestMeasure).not.toHaveBeenCalled();

    endViewComposition(view);
    await Promise.resolve();
    expect(updates).toEqual(["render"]);
    expect(requestMeasure).toHaveBeenCalledOnce();
  });

  it("reports only one active-to-inactive transition", () => {
    const guard = new CompositionGuard();
    guard.start();

    expect(guard.end()).toBe(true);
    expect(guard.end()).toBe(false);
  });
});

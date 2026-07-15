import { describe, expect, it } from "vitest";
import { EditorPerformanceMetrics } from "../src/editor/performance/metrics";

describe("EditorPerformanceMetrics", () => {
  it("keeps bounded samples and reports useful percentiles", () => {
    const metrics = new EditorPerformanceMetrics();
    for (let durationMs = 1; durationMs <= 300; durationMs += 1) {
      metrics.record({
        name: "typora-decoration",
        durationMs,
        documentLength: 1_000_000,
        viewportCharacters: 4_000,
      });
    }
    const summary = metrics.summary("typora-decoration");
    expect(summary?.count).toBe(240);
    expect(summary?.maxMs).toBe(300);
    expect(summary?.latestDocumentLength).toBe(1_000_000);
  });
});

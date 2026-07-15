export type EditorMetricName = "typora-decoration";

export interface EditorPerformanceSample {
  name: EditorMetricName;
  durationMs: number;
  documentLength: number;
  viewportCharacters: number;
  timestamp: number;
}

export interface EditorPerformanceSummary {
  count: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  latestDocumentLength: number;
}

const MAX_SAMPLES = 240;

export class EditorPerformanceMetrics {
  private samples: EditorPerformanceSample[] = [];

  record(sample: Omit<EditorPerformanceSample, "timestamp">): void {
    this.samples.push({ ...sample, timestamp: Date.now() });
    if (this.samples.length > MAX_SAMPLES) {
      this.samples.splice(0, this.samples.length - MAX_SAMPLES);
    }
  }

  summary(name: EditorMetricName): EditorPerformanceSummary | undefined {
    const matching = this.samples.filter((sample) => sample.name === name);
    if (matching.length === 0) return undefined;
    const durations = matching
      .map((sample) => sample.durationMs)
      .sort((a, b) => a - b);
    return {
      count: matching.length,
      medianMs: percentile(durations, 0.5),
      p95Ms: percentile(durations, 0.95),
      maxMs: durations[durations.length - 1],
      latestDocumentLength: matching[matching.length - 1].documentLength,
    };
  }

  clear(): void {
    this.samples = [];
  }
}

function percentile(sorted: readonly number[], ratio: number): number {
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * ratio));
  return sorted[index];
}

export const editorPerformanceMetrics = new EditorPerformanceMetrics();

if (import.meta.env.DEV && typeof window !== "undefined") {
  window.__ZZYPHYR_PERFORMANCE__ = {
    summary: () => editorPerformanceMetrics.summary("typora-decoration"),
    clear: () => editorPerformanceMetrics.clear(),
  };
}

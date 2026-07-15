/// <reference types="vite/client" />

interface Window {
  __TAURI_INTERNALS__?: Record<string, unknown>;
  __ZZYPHYR_PERFORMANCE__?: {
    summary(): import("./editor/performance/metrics").EditorPerformanceSummary | undefined;
    clear(): void;
  };
}

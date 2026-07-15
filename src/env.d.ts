/// <reference types="vite/client" />

interface Window {
  __TAURI_INTERNALS__?: Record<string, unknown>;
  __ZZYPHYR_PERFORMANCE__?: {
    summary(): import("./editor/performance/metrics").EditorPerformanceSummary | undefined;
    clear(): void;
  };
  __ZPHYR_TRANSACTION_AUDIT__?: { transactions: number };
  __ZPHYR_SCROLL_TEST__?: {
    loadGenerated(bytes: number): Promise<number>;
    resetTransactions(): void;
    snapshot(): { from: number; top: number | null; transactions: number };
    anchorTop(position: number): number | null;
    typeSamples(count: number): Promise<void>;
    toggleTheme(): Promise<void>;
  };
}

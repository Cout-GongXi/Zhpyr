/// <reference types="vite/client" />

interface Window {
  __TAURI_INTERNALS__?: Record<string, unknown>;
  __ZPHYR_TRANSACTION_AUDIT__?: { transactions: number };
  __ZPHYR_SCROLL_TEST__?: {
    loadGenerated(bytes: number): Promise<number>;
    resetTransactions(): void;
    snapshot(): { from: number; top: number | null; transactions: number };
    anchorTop(position: number): number | null;
    typeSamples(count: number): Promise<{ p95Ms: number; samples: number[] }>;
    toggleTheme(): Promise<void>;
  };
}

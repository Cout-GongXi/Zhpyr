import type { ViewUpdate } from "@codemirror/view";

export interface TextEdit {
  fromLine: number;
  fromUtf16Column: number;
  toLine: number;
  toUtf16Column: number;
  insert: string;
  revision: number;
}

export interface DocumentSync {
  push(update: ViewUpdate): void;
  flush(): Promise<void>;
  dispose(): Promise<void>;
}

export type SyncState = "浏览器预览" | "已同步" | "同步中" | "同步失败";

export interface DocumentSnapshot {
  revision: number;
  chars: number;
  lines: number;
}

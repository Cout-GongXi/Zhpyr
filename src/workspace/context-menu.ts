import type { WorkspaceNode } from "./tauri-workspace";

export type WorkspaceMenuAction =
  | "open"
  | "new-window"
  | "new-file"
  | "new-directory"
  | "duplicate"
  | "rename"
  | "delete"
  | "properties"
  | "copy-path"
  | "reveal";

export function workspaceNodeFromFilePath(path: string): WorkspaceNode {
  const normalized = path.replace(/\\/g, "/");
  const separator = normalized.lastIndexOf("/");
  const name = separator >= 0 ? normalized.slice(separator + 1) : normalized;
  const rawParent = separator >= 0 ? normalized.slice(0, separator) : ".";
  const parentPath = separator === 0
    ? "/"
    : /^[A-Za-z]:$/.test(rawParent)
      ? `${rawParent}/`
      : rawParent;
  return {
    name,
    path: normalized,
    parentPath,
    isDirectory: false,
    isMarkdown: /\.(?:md|markdown)$/i.test(name),
  };
}

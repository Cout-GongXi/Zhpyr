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

export type WorkspaceMenuActionHandler = (
  action: WorkspaceMenuAction,
  node: WorkspaceNode,
) => void | Promise<void>;

export async function showWorkspaceNodeMenu(
  node: WorkspaceNode,
  runAction: WorkspaceMenuActionHandler,
): Promise<void> {
  const { Menu } = await import("@tauri-apps/api/menu");
  const item = (id: WorkspaceMenuAction, text: string, enabled = true) => ({
    id: `workspace-${id}`,
    text,
    enabled,
    action: () => void Promise.resolve(runAction(id, node)).catch((error) => {
      window.dispatchEvent(new CustomEvent("zphyr-workspace-error", { detail: error }));
    }),
  });
  const common = [
    item("new-window", "在新窗口中打开", node.isDirectory || node.isMarkdown),
    item("new-file", "新建文件"),
    item("new-directory", "新建文件夹"),
  ];
  const menu = await Menu.new({
    items: node.isDirectory
      ? [
          ...common,
          item("rename", "重命名"),
          item("delete", "删除"),
          item("properties", "显示文件属性"),
          item("copy-path", "复制文件路径"),
          item("reveal", "打开文件位置"),
        ]
      : [
          item("open", "打开"),
          ...common,
          item("duplicate", "创建副本"),
          item("rename", "重命名"),
          item("delete", "删除"),
          item("properties", "显示文件属性"),
          item("copy-path", "复制文件路径"),
          item("reveal", "打开文件位置"),
        ],
  });
  await menu.popup();
}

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

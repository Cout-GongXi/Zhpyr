import type { ThemeId } from "../theme";

export type AppCommandId =
  | "file.new" | "file.open" | "file.save" | "file.saveAs" | "file.openRecent"
  | "file.quickOpen" | "file.properties" | "file.revealTree" | "file.reveal"
  | "file.delete" | "file.closeTab"
  | "edit.undo" | "edit.redo" | "edit.cut" | "edit.copy" | "edit.copyImage"
  | "edit.paste" | "edit.selectAll" | "edit.copyPlain" | "edit.copyMarkdown"
  | "edit.copyHtml" | "edit.copySimplified" | "edit.pastePlain" | "edit.insertImage"
  | "paragraph.heading" | "paragraph.promote" | "paragraph.demote" | "paragraph.table"
  | "paragraph.mathBlock" | "paragraph.codeBlock" | "paragraph.quote"
  | "paragraph.orderedList" | "paragraph.unorderedList" | "paragraph.taskList"
  | "format.bold" | "format.italic" | "format.underline" | "format.code"
  | "format.inlineMath" | "format.strike" | "format.comment" | "format.link"
  | "view.toggleSidebar" | "view.toggleTheme" | "view.toggleSourceMode"
  | "view.files" | "view.outline" | "view.search" | "theme.select"
  | "app.openSettings";

export interface AppCommandPayload {
  id: AppCommandId;
  argument?: string;
}

export interface AppCommandDefinition {
  id: AppCommandId;
  label: string;
  shortcut?: string;
}

export type AppCommandHandler = (argument?: string) => void | Promise<void>;

export const APP_COMMANDS: readonly AppCommandDefinition[] = [
  { id: "file.new", label: "新建标签页", shortcut: "Mod-N" },
  { id: "file.open", label: "打开", shortcut: "Mod-O" },
  { id: "file.save", label: "保存", shortcut: "Mod-S" },
  { id: "file.saveAs", label: "另存为", shortcut: "Shift-Mod-S" },
  { id: "file.openRecent", label: "打开最近文件" },
  { id: "file.quickOpen", label: "快速打开", shortcut: "Shift-Mod-O" },
  { id: "file.properties", label: "显示简介" },
  { id: "file.revealTree", label: "在文件树中显示" },
  { id: "file.reveal", label: "打开文件位置" },
  { id: "file.delete", label: "删除" },
  { id: "file.closeTab", label: "关闭标签", shortcut: "Mod-W" },
  { id: "edit.undo", label: "撤销", shortcut: "Mod-Z" },
  { id: "edit.redo", label: "重做", shortcut: "Shift-Mod-Z" },
  { id: "edit.cut", label: "剪切", shortcut: "Mod-X" },
  { id: "edit.copy", label: "复制", shortcut: "Mod-C" },
  { id: "edit.copyImage", label: "复制图片" },
  { id: "edit.paste", label: "粘贴", shortcut: "Mod-V" },
  { id: "edit.selectAll", label: "全选", shortcut: "Mod-A" },
  { id: "edit.copyPlain", label: "复制为纯文本" },
  { id: "edit.copyMarkdown", label: "复制为 Markdown", shortcut: "Shift-Mod-C" },
  { id: "edit.copyHtml", label: "复制为 HTML 代码" },
  { id: "edit.copySimplified", label: "复制内容并简化格式" },
  { id: "edit.pastePlain", label: "粘贴为纯文本", shortcut: "Shift-Mod-V" },
  { id: "edit.insertImage", label: "插入图片", shortcut: "Shift-Mod-I" },
  { id: "paragraph.heading", label: "标题" },
  { id: "paragraph.promote", label: "提升标题级别", shortcut: "Mod-=" },
  { id: "paragraph.demote", label: "降低标题级别", shortcut: "Mod--" },
  { id: "paragraph.table", label: "表格" },
  { id: "paragraph.mathBlock", label: "公式块", shortcut: "Alt-Mod-B" },
  { id: "paragraph.codeBlock", label: "代码块", shortcut: "Alt-Mod-C" },
  { id: "paragraph.quote", label: "引用", shortcut: "Alt-Mod-Q" },
  { id: "paragraph.orderedList", label: "有序列表", shortcut: "Alt-Mod-O" },
  { id: "paragraph.unorderedList", label: "无序列表", shortcut: "Alt-Mod-U" },
  { id: "paragraph.taskList", label: "任务列表", shortcut: "Alt-Mod-X" },
  { id: "format.bold", label: "加粗", shortcut: "Mod-B" },
  { id: "format.italic", label: "斜体", shortcut: "Mod-I" },
  { id: "format.underline", label: "下划线", shortcut: "Mod-U" },
  { id: "format.code", label: "代码", shortcut: "Ctrl-`" },
  { id: "format.inlineMath", label: "内联公式", shortcut: "Ctrl-M" },
  { id: "format.strike", label: "删除线", shortcut: "Ctrl-Shift-`" },
  { id: "format.comment", label: "注释", shortcut: "Ctrl--" },
  { id: "format.link", label: "超链接", shortcut: "Mod-K" },
  { id: "view.toggleSourceMode", label: "源代码模式", shortcut: "Mod-/" },
  { id: "view.toggleSidebar", label: "显示 / 隐藏侧边栏", shortcut: "Shift-Mod-L" },
  { id: "view.files", label: "文件树" },
  { id: "view.outline", label: "大纲" },
  { id: "view.search", label: "搜索", shortcut: "Mod-F" },
  { id: "view.toggleTheme", label: "切换主题" },
  { id: "theme.select", label: "选择主题" },
  { id: "app.openSettings", label: "设置" },
];

export class CommandRegistry {
  private readonly handlers = new Map<AppCommandId, AppCommandHandler>();
  register(id: AppCommandId, handler: AppCommandHandler): () => void {
    this.handlers.set(id, handler);
    return () => { if (this.handlers.get(id) === handler) this.handlers.delete(id); };
  }
  async execute(id: AppCommandId, argument?: string): Promise<boolean> {
    const handler = this.handlers.get(id);
    if (!handler) return false;
    await handler(argument);
    return true;
  }
  has(id: AppCommandId): boolean { return this.handlers.has(id); }
}

export const appCommands = new CommandRegistry();

export function themeCommand(themeId: ThemeId): AppCommandPayload {
  return { id: "theme.select", argument: themeId };
}

export function commandFromKeyboardEvent(event: KeyboardEvent): AppCommandPayload | null {
  if (event.isComposing) return null;
  const key = event.key.toLowerCase();
  const primary = event.metaKey || event.ctrlKey;
  const primaryOnly = primary && !event.altKey;
  const altPrimary = primary && event.altKey;
  const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent);

  if (!primary && event.altKey && key === "-") return { id: "format.comment" };

  if (event.metaKey && event.ctrlKey && !event.altKey) {
    if (key === "1") return { id: "view.outline" };
    if (key === "3") return { id: "view.files" };
  }
  if (!event.metaKey && event.ctrlKey && event.altKey) {
    if (key === "1") return { id: "view.outline" };
    if (key === "3") return { id: "view.files" };
  }
  if (altPrimary) {
    const ids: Record<string, AppCommandId> = {
      b: "paragraph.mathBlock", c: "paragraph.codeBlock", q: "paragraph.quote",
      o: "paragraph.orderedList", u: "paragraph.unorderedList", x: "paragraph.taskList",
    };
    return ids[key] ? { id: ids[key] } : null;
  }
  if (!event.metaKey && event.ctrlKey && !event.altKey) {
    if (key === "`" && event.shiftKey) return { id: "format.strike" };
    if (key === "`") return { id: "format.code" };
    if (key === "m") return { id: "format.inlineMath" };
    if (key === "-" && !event.shiftKey && isMac) return { id: "format.comment" };
  }
  if (!primaryOnly) return null;
  if (/^[0-6]$/.test(key) && !event.shiftKey) return { id: "paragraph.heading", argument: key };
  if (["x", "a"].includes(key) || (key === "c" && !event.shiftKey) || (key === "v" && !event.shiftKey)) return null;
  const ids: Record<string, AppCommandId> = {
    n: "file.new", o: event.shiftKey ? "file.quickOpen" : "file.open",
    s: event.shiftKey ? "file.saveAs" : "file.save", w: "file.closeTab",
    z: event.shiftKey ? "edit.redo" : "edit.undo",
    c: "edit.copyMarkdown", v: "edit.pastePlain",
    b: "format.bold", i: event.shiftKey ? "edit.insertImage" : "format.italic",
    u: "format.underline", k: "format.link", f: "view.search",
    "/": "view.toggleSourceMode", l: "view.toggleSidebar",
    "=": "paragraph.promote", "+": "paragraph.promote", "-": "paragraph.demote",
  };
  const id = ids[key];
  if (!id) return null;
  if (key === "l" && !event.shiftKey) return null;
  return { id };
}

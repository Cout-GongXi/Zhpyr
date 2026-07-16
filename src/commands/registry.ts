export type AppCommandId =
  | "file.new"
  | "file.open"
  | "file.save"
  | "file.saveAs"
  | "file.closeTab"
  | "edit.undo"
  | "edit.redo"
  | "edit.insertImage"
  | "view.toggleSidebar"
  | "view.toggleTheme"
  | "view.toggleSourceMode"
  | "app.openSettings";

export interface AppCommandDefinition {
  id: AppCommandId;
  label: string;
  shortcut?: string;
}

export type AppCommandHandler = () => void | Promise<void>;

export const APP_COMMANDS: readonly AppCommandDefinition[] = [
  { id: "file.new", label: "新建", shortcut: "Mod-N" },
  { id: "file.open", label: "打开", shortcut: "Mod-O" },
  { id: "file.save", label: "保存", shortcut: "Mod-S" },
  { id: "file.saveAs", label: "另存为", shortcut: "Shift-Mod-S" },
  { id: "file.closeTab", label: "关闭标签", shortcut: "Mod-W" },
  { id: "edit.undo", label: "撤销", shortcut: "Mod-Z" },
  { id: "edit.redo", label: "重做", shortcut: "Shift-Mod-Z" },
  { id: "edit.insertImage", label: "插入图片", shortcut: "Shift-Mod-I" },
  { id: "view.toggleSidebar", label: "切换侧栏" },
  { id: "view.toggleTheme", label: "切换主题" },
  { id: "view.toggleSourceMode", label: "切换源码模式", shortcut: "Mod-/" },
  { id: "app.openSettings", label: "设置" },
];

export class CommandRegistry {
  private readonly handlers = new Map<AppCommandId, AppCommandHandler>();

  register(id: AppCommandId, handler: AppCommandHandler): () => void {
    this.handlers.set(id, handler);
    return () => {
      if (this.handlers.get(id) === handler) this.handlers.delete(id);
    };
  }

  async execute(id: AppCommandId): Promise<boolean> {
    const handler = this.handlers.get(id);
    if (!handler) return false;
    await handler();
    return true;
  }

  has(id: AppCommandId): boolean {
    return this.handlers.has(id);
  }
}

export const appCommands = new CommandRegistry();

export function commandFromKeyboardEvent(event: KeyboardEvent): AppCommandId | null {
  if (event.isComposing || (!event.metaKey && !event.ctrlKey)) return null;
  const key = event.key.toLowerCase();
  if (key === "n") return "file.new";
  if (key === "o") return "file.open";
  if (key === "s") return event.shiftKey ? "file.saveAs" : "file.save";
  if (key === "w") return "file.closeTab";
  if (key === "z") return event.shiftKey ? "edit.redo" : "edit.undo";
  if (key === "i" && event.shiftKey) return "edit.insertImage";
  if (key === "/") return "view.toggleSourceMode";
  return null;
}

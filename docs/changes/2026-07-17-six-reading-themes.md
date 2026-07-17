# 六套阅读与写作主题

## Behavior

- 浅色主题调整为 Paper、GitHub Light 与 Editorial；深色主题调整为 GitHub Dark、Catppuccin Macchiato 与 Midnight Ink。
- 每套主题同时控制应用、编辑器、侧边栏、弹窗与悬浮层的背景层级，并定义正文、标题、辅助和禁用文字。
- 主题现在覆盖链接、选区、当前行、光标、搜索结果、拼写提示、H1–H6、引用、表格、代码块、行内代码、正文行高和阅读宽度。
- “系统默认”字体跟随主题的中英文排版栈；用户手动选择或导入的字体继续优先应用。

## Impact

- `ThemeDefinition` 新增用途说明、完整交互状态和 `ThemeTypography`，并统一发布为应用与 Atomic CSS Variables、HTML Shadow DOM 样式和 Naive UI overrides。
- 会话 schema 升级到 v4；旧 `newsprint`、`graphite`、`night`、`ocean` 分别迁移到 Editorial、GitHub Dark、Catppuccin Macchiato、Midnight Ink。
- GitHub 主题使用更紧凑的技术文档排版和 H1/H2 分隔线；Paper、Editorial 与 Midnight Ink 使用适合长文的衬线回退栈和不同阅读宽度。

## Verification

- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check`
- 自动测试检查六主题注册、旧会话迁移、正文/标题 WCAG AA 对比度、主题排版和交互变量，以及主题切换不修改 Markdown、selection 或 undo history。

## Compatibility

- 支持 macOS 与 Windows；主题不下载或捆绑第三方字体。
- 旧会话中的标签、草稿、字体、缩放和工作区设置保持不变，仅迁移主题标识。
- Markdown 仍是唯一可编辑数据源；主题切换只重配 CodeMirror/Atomic 外观，不创建正文副本。

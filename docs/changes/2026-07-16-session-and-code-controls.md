# 标签隔离、代码块控件与文件树图标

## Behavior

- 代码块语言输入框支持上下方向键选择候选项、Enter 应用当前候选项、Escape 关闭候选菜单；鼠标选择继续可用。
- 复制代码图标保持无边框图标样式，复制成功时仍显示短暂对勾反馈。
- 代码块头尾通过固定高度内的视觉分隔与正文区分，不向 CodeMirror 行盒模型引入动态 margin 或 padding。
- 文件树使用本地 Icons8 图标显示关闭文件夹、打开文件夹、打开动画及 Markdown 文档。
- 标签切换、延迟大纲/脚注刷新与 Typora 装饰刷新均校验所属 EditorState，过期异步回调不再能作用于另一个标签页。

## Impact

- 多标签内容、选区、装饰与异步刷新保持会话隔离，避免标签标题与正文不一致或渲染层被旧会话覆盖。
- 长时间打开文档后，过期的后台刷新不会覆盖当前文档的持久装饰层。
- 代码语言选择可完全通过键盘完成，文件树的目录状态更易辨识。

## Verification

- `npm run typecheck`
- `npx vitest run tests/media-code-math.test.ts tests/document-session-manager.test.ts tests/sidebar-shell.test.ts`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check`
- `npm run test:scroll`
- `npm run tauri build -- --bundles dmg`

## Compatibility

- 不改变 Markdown 格式、文件会话 schema、文档同步协议或既有快捷键。
- 图标作为应用内静态资源打包；macOS 与 Windows 均使用同一前端资源。

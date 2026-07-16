# 会话绑定、自然块渲染与启动偏好

## Behavior

- 标签切换会核对 CodeMirror 状态中的文档 ID；即使异步视图回调曾使共享 EditorView 落在错误状态，再次选择标签也会恢复该标签自己的状态。错误绑定的状态不会写回其他标签。
- Mermaid、块公式、表格和 HTML 块不再建立内部滚动容器。块使用固定的 CodeMirror 高度外框；内容超过外框时在内部缩放适配，因此异步渲染只改变绘制，不改变滚动中的块高度。
- 围栏代码块仅在块头使用同色系的绘制间隔，块尾不再额外分隔，也不改变任何 CodeMirror 行高。
- 文件树的“选择目录”入口改为无边框的文字操作。
- 设置面板更新为分组布局，可选择下次启动恢复上次文档或新建 Markdown 文档，并可设置“打开文件”对话框的默认目录。

## Impact

- 每个标签仍只保留独立 `EditorState`，共享的 `EditorView` 不会因失配状态污染其它标签的正文、选择、历史或同步会话。
- 富块不再显示不必要的横向或纵向滚动条；首次异步渲染也不改变 CodeMirror 的块高度，后续相同文档会话会复用已测得的几何高度。
- 旧会话文件仍可恢复；新增默认目录字段缺失时会采用系统默认位置。

## Verification

- `npx vitest run tests/document-session-manager.test.ts tests/media-code-math.test.ts tests/app-shell.test.ts tests/sidebar-shell.test.ts`
- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check`
- `npm run tauri build -- --bundles dmg`

## Compatibility

- Markdown 源码、文档同步协议、Tauri 后端和现有会话 schema 保持兼容。
- 原有会话没有默认打开目录时，会自动回退到系统文件选择器的默认目录。

# Markdown 剪贴板格式保留

## Behavior

Markdown-aware paste now also converts semantic `text/html` clipboard payloads into Markdown when an external application does not expose `text/markdown`. Headings, emphasis, links, images, lists, quotes, code, tables, and common block structure are preserved; image payloads still retain priority.

- 从 Zphyr 复制选区时，同时写入 `text/plain`、`text/markdown` 和 `text/x-markdown`，内容始终来自 Markdown 唯一数据源。
- 粘贴时优先读取剪贴板中的 Markdown MIME 内容，保留标题、列表、链接、强调、代码等 Markdown 语法，而不是退回可见纯文本。
- 只有纯文本的剪贴板继续交给 CodeMirror 默认粘贴；图片剪贴板仍优先走现有随机命名和 `assets/` 导入流程。
- 表格单元格同样优先使用 Markdown MIME，并继续折叠换行、转义竖线以保持 GFM 表格结构有效。

## Impact

- 所见即所得和源码模式共享相同的 Markdown 剪贴板行为，不新增文档文本副本。
- Markdown 粘贴仍通过单个 CodeMirror transaction 写入，继续参与撤销、revision 和 Rust Rope 增量同步。

## Verification

- `npm run typecheck`
- `npm run test:run -- tests/atomic/editor-core.test.ts`
- 自动化测试覆盖原始 Markdown MIME 复制、Markdown 优先粘贴和纯文本回退。

## Compatibility

- 支持标准 `text/markdown` 以及常见兼容类型 `text/x-markdown`。
- 不提供 Markdown MIME 但提供语义 HTML 的外部应用会转换标题、列表、链接、图片、引用、代码和表格；仅提供纯文本时仍保持原样粘贴。

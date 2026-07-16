# 代码语言、主题与图片交互修复

## Behavior

普通 fenced code 不再显示左侧强调竖线，closing fence 与已有空行共同提供且只提供一行块后间距。语言输入与 Markdown mixed parser 统一使用 CodeMirror 官方 `@codemirror/language-data` 注册表，支持 140+ 种按需加载语言；`env`/`dotenv` 使用官方 properties grammar。代码 token 的颜色跟随当前 Zphyr 主题。

Atomic 图片右键菜单在浅色主题下使用浅色 surface、文字、边框和 hover token。图片缩放写回 `<img style="zoom:…">` 后，点击预览会在其上方恢复同一段 HTML 源码，继续以 Markdown/HTML 文本作为唯一数据源。

## Impact

私有 Atomic 包新增 `@codemirror/language-data` 依赖。语言描述按需动态载入，初始编辑器不会同步装载全部 grammar。主题注册表同时发布应用变量和 Atomic 语法/弹出层变量；Atomic 只负责 highlight tag 到语义 token 的映射。

图片 HTML source 由 viewport-local inline Decoration 隐藏，图片 block Widget 不再永久替换该 source。点击只修改 CodeMirror selection，不创建第二份图片或正文状态。

## Verification

- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check`
- 内置浏览器验证 JavaScript 高亮、无左侧竖线、单行块后间距、浅色图片菜单和缩放后源码恢复

## Compatibility

Markdown、info suffix、未知语言标识、Mermaid 专用预览、Undo/Redo、Rust Rope revision、Tauri macOS/Windows 边界均保持不变。新增语言以独立 Vite chunk 按需加载；源码模式仍显示完整围栏和 HTML 图片源码。

# 应用高度与编辑器滚动修复

## Behavior

Naive UI 根 Provider 现在明确占满应用视口。左侧文件/大纲栏和右上角快捷图标保持可见，长文章由 CodeMirror 自己的滚动容器上下滚动，文字、选择和光标不再因页面级滚动发生坐标偏移。

## Impact

`NConfigProvider` 使用 Vue 公共 `class` 透传获得产品自有的 `app-provider` 类。Provider 和应用外壳都建立 `width/height: 100%`、`min-size: 0` 与 `overflow: hidden` 边界，不依赖 Naive UI 内部类名。Markdown、EditorState、Rust Rope 和保存协议没有变化。

## Verification

- 在 1280×720 视口确认 Provider、应用外壳和编辑器面板高度均等于视口高度。
- 加载长 Markdown 后确认 `.cm-scroller` 的 `scrollHeight` 大于 `clientHeight`，且滚动只改变其 `scrollTop`。
- 确认侧栏、标题栏按钮和状态栏在滚动前后位置不变。
- 运行 `npm run typecheck`、`npm run test:run`、`npm run build` 和 `npm run docs:check`。

## Compatibility

修复适用于 macOS 和 Windows 的 Tauri WebView，也适用于浏览器开发环境。没有更改主题、会话或 Markdown 数据格式。

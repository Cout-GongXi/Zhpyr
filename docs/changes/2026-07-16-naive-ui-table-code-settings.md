# Naive UI、表格与代码块重构

## Behavior

Zphyr 的 Vue 应用控件已统一迁移到 Naive UI。标题栏、文档标签、文件树、大纲、右键菜单、设置、确认、输入与消息提示使用同一 Provider 和主题覆盖；Tauri 文件选择器、系统菜单以及 Atomic Widget 内部的最小 DOM 控件继续保留各自的平台边界。

Atomic 表格现在无损解析和序列化 GFM 列对齐。聚焦表格后可调整当前列的左、中、右对齐，通过 10×10 网格确认调整表格尺寸，或删除当前表格并使用 Undo 恢复。固定宽度表格和单元格换行取代横向滚动。普通 fenced code 在所见即所得模式显示可编辑语言栏、补全候选和仅复制代码正文的按钮；Mermaid 仍由专用预览负责。

设置页新增四种启动行为、标签切换/窗口失焦自动保存、启动侧栏、系统字体、12–32px 字号、50%–200% 文档缩放，以及三套浅色和三套深色主题。设置弹窗支持八方向调整尺寸并持久化。右上角按钮在浅色和深色模式间切换，并恢复各模式上次选择的主题。

## Impact

新增并锁定 Naive UI 与 Ionicons 依赖，移除未使用的 Lucide 依赖。会话 schema 升级为 v3；旧 `theme`、`restoreLastSession` 和 `defaultOpenDirectory` 只在一次性迁移中读取，运行时不再依赖旧字段。Pinia 仍只保存界面和会话元数据，正文仍只存在于 CodeMirror `EditorState.doc` 与同 revision 的 Rust Rope。

设置卡片通过 Naive UI 公共 `contentClass` 接口建立可滚动内容边界，不依赖组件内部类名。工作区文件树通过 `NTree.onLoad` 的 Promise 接口异步展开，并启用组件自带的虚拟滚动和加载状态。

`AtomicPlatformServices` 新增确认和文本剪贴板能力，表格及代码块仍通过标准 Markdown transaction 写入正文。代码块装饰只处理可视区域，表格也不创建 Vue 子应用，避免把 10–20MB 文档变成全文响应式状态。

后台 Lezer 推进的单次 idle 预算收紧为 2ms，并继续按 64KiB 批量发布增量结果，防止主题/宽度变化后的滚动空闲窗口形成长任务。

## Verification

- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `npm run docs:check`
- `npm run benchmark:atomic`

测试覆盖六套主题及 Naive overrides、Vue 原生交互控件清零、GFM 对齐往返、当前列对齐、网格尺寸确认、删除与撤销、代码语言提示、info suffix、复制范围、Mermaid 隔离、会话 v1/v2 到 v3 迁移，以及现有 IME、UTF-16、Rust Rope 和多标签回归。

## Compatibility

Markdown 文件格式、Rust Rope 增量协议、Tauri macOS/Windows 平台边界均未改变。现有 GFM 对齐标记会被保留；旧会话自动迁移到纸白/夜幕默认主题和等价启动行为。源码模式始终显示完整 Markdown。CodeMirror、Atomic Widget 和 `contenteditable` 单元格属于编辑内核，不受“Vue 控件必须使用 Naive UI”规则影响。

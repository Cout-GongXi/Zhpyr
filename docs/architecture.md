# 编辑器内核架构

## 内容所有权

正文只存在于 CodeMirror `EditorState.doc`。Vue 组件只通过 `shallowRef<EditorView>` 持有编辑器实例；Pinia 当前只保存标题、脏状态和状态栏文本。Rust 的 Rope 是用于保存、搜索和后台任务的修订镜像，不是 UI 的第二套编辑状态。

## Typora Mode

Lezer Markdown 负责增量语法树。Typora Mode 把 Decoration 分成两个生命周期不同的层：

1. structural decorations 包含图片、公式、表格、HTML 和 Mermaid 等 replacement；layout decorations 包含标题字号、隐藏标记、强调、链接、列表、引用、行内代码和围栏代码等会影响字体度量、宽度、换行、padding 或行高的 mark/line/widget。首次加载时解析全文并为两层建立持久 `DecorationSet`，滚动不删除任何离屏 layout 或 structural range。
2. paint-only decorations 只允许颜色和背景等不改变几何尺寸的效果；当前 Typora 语法样式均由持久 layout 层提供，不需要按 viewport 创建第二份语法范围。
3. 文档 transaction 先通过 `ChangeSet` 映射已有 structural/layout ranges，再只过滤和重建 changed top-level blocks。selection 变化只重建旧 owner 和新 owner；`viewportChanged` 不 dispatch Typora decoration effect。
4. 从每个 selection 的端点向语法树祖先回溯得到活动源码 owner；多行选区只通过持久 replacement 索引查找实际穿过的 replacement，不扫描整段 selection。
5. 非活动语法标记使用零字号 mark 隐藏，不删除文档内容。链接只在局部 `Link` 节点内定位标题和目标；列表、任务框与引用由 CSS 呈现，源字符始终保留在文档中。

标题、强调、链接、列表和行内代码只使用 mark Decoration。围栏代码块不再替换为 Widget：围栏行以零高度 mark 隐藏，代码正文使用 line Decoration 形成始终可编辑的统一面板，Java 解析器按可见代码块语言异步加载。图片和非活动公式使用 `Decoration.replace` Widget；活动块公式保留可编辑源码，并在块后追加实时 KaTeX 预览。复制、粘贴、撤销和正文所有权仍完全属于 CodeMirror。

structural 层由 `StateField<TyporaDecorationState>` 提供，状态同时保存 `display`、`atomic` 和 `replacementRanges`；layout 层由独立 `StateField<DecorationSet>` 提供。点击 replacement 后，selection、forced active range 和两层 Decoration 在同一个 transaction 中更新。selection 更新先比较活动范围签名；composition 期间 StateField 只通过 transaction mapping 更新旧 Decoration。

block Widget 的垂直间距必须进入 CodeMirror 高度模型，不得在 CodeMirror 管理的 widget 或 `.cm-line` 上使用未建模的垂直 margin。每个文档会话拥有独立 `WidgetGeometryRegistry`；key 包含文档 ID、Widget 类型、源码哈希、主题、编辑区宽度 bucket 和渲染变体，关闭会话时整体释放。图片、公式、表格、HTML 和 Mermaid 构造时从 registry 捕获稳定高度并把它纳入 `eq()`。测量只更新 registry 并调用 CodeMirror measure，不 dispatch transaction，也不重建 Widget。公式、Mermaid、表格和 HTML 使用固定的稳定外框；pending/error/final 内容只在框内绘制，超出空间的内容在内部缩放适配，不建立内部滚动容器，也不改变滚动中的块高度。图片优先使用批量固有尺寸直接建立精确外框，晚到的远程尺寸只在滚动停止后更新外框并请求 measure。ResizeObserver 仅在 width bucket 变化时 composition-safe 地切换到新宽度 key 并重建结构层；旧宽度记录保留供窗口恢复该宽度时复用。实现不读取或修正 `scrollTop`。

CodeMirror 对离屏普通文本先按默认行高估算，再在内容进入 DOM 时测量。为避免自定义行样式触发反向高度修正，Typora 标题、围栏、代码正文、数学源码、表格源码和 HTML 源码共享一个固定的 `--editor-line-height`；首尾边界用不参与布局的 inset shadow 绘制，任何 `.cm-line` 都不再增加上下 padding。`.cm-scroller` 使用原生滚动元素、强制即时滚动并关闭浏览器 `overflow-anchor`，只保留 CodeMirror 自己的高度锚定。

列表、引用和围栏补齐的 Enter 行为只检查当前行，不扫描全文。命令使用 `EditorState.changeByRange`，因此正向/反向选区和多光标不会构造无效 selection；composition 期间命令直接交还给 CodeMirror 与浏览器。

## IME 边界

`compositionstart` 后 Typora Mode 进入冻结状态。composition 产生的文档变化只用于映射已有 Decoration，不重新遍历语法树；`compositionend` 后通过微任务请求一次刷新。命令和未来输入规则必须在 `view.composing` 或 `InputEvent.isComposing` 时退出。

## 前后端增量协议

每个 CodeMirror 文档事务获得一个递增 revision。同一事务内的多处编辑共享 revision，坐标都相对于该事务开始时的文档。Rust 按 revision 分组，并在组内从后向前应用编辑。

```ts
interface TextEdit {
  fromLine: number
  fromUtf16Column: number
  toLine: number
  toUtf16Column: number
  insert: string
  revision: number
}
```

JS 字符串和 CodeMirror 位置使用 UTF-16 code unit；Rust 会验证列位置不能落在代理对中间，再转换成 Rope 的 Unicode scalar char index。

同一批 IPC 如果只有部分 revision 成功，前端先读取后端快照，只重放尚未确认的 revision；如果命令已成功但响应丢失，则直接接受后端 revision。失败批次会保留到下一次显式 flush，保存操作不会越过同步失败继续写盘。

## 文件加载

Rust 最多读取前 1 MiB 样本进行编码检测，然后重新以 64 KiB 缓冲区流式解码并构建 Rope。前端不会接收一个完整文件字符串，而是按 256K Unicode scalar 请求 Rope 切片，逐块追加到一个只读 CodeMirror 状态。加载 transaction 带独立 Annotation，不进入撤销历史，也不会被回传成用户编辑。加载完成后才开启编辑与增量同步。

非 UTF-8 文件可以正确读取；P0 保存统一输出 UTF-8，编码保留在文档元数据中。

## 性能纪律

- 每次按键只创建本次 transaction 的增量，不调用 `doc.toString()`。
- Tauri 调用以 32ms 防抖并串行发送，避免跨批次乱序。
- structural 和 layout Decoration 全文持久化；滚动不重建 Typora Decoration，也不改变高度模型。
- 文档变化只重建合并后的受影响 Markdown 块，不在按键或滚动时全量扫描全文。
- 图片 Widget 只在进入 CodeMirror 可见 DOM 后加载，已挂载图片使用 eager 解码以尽快用固有尺寸收敛外框；KaTeX JS、CSS 和字体只在第一个可见公式 Widget 挂载后动态加载。
- Rust Rope 保存使用流式 writer；后续搜索和索引不需要把全文传回前端。

开发构建会保留最近 240 次 Typora Decoration 重建耗时，并统计中位数、P95 和最大值。在浏览器开发工具中可调用 `window.__ZZYPHYR_PERFORMANCE__.summary()`，也可以运行 `npm run benchmark:core` 获取可重复的核心大文档基线。

## 主题系统

Pinia 只保存语义 `themeId`，不保存颜色表或 Markdown。应用把 `themeId` 写入根元素的 `data-theme`，light/dark 主题在全局 CSS 中定义 `--editor-bg`、`--surface-bg`、`--text-primary`、`--text-muted`、`--heading-color`、`--code-bg`、`--widget-border`、`--table-header-bg`、`--selection-bg`、`--accent-color` 等语义变量。应用壳、Typora CSS、CodeMirror theme 和语法高亮只引用这些变量。

CodeMirror 使用 `Compartment` 保存当前 editor theme extension，并通过 Facet 向 structural widget 提供 theme ID。主题切换只 reconfigure compartment，transaction 不修改 `EditorState.doc`、selection，也不进入 undo history。Typora Mode 在 reconfigure 后重建 structural decorations；composition 期间重建延迟到 `compositionend`。

HTML Shadow DOM 直接消费可继承的 CSS variables。Mermaid widget 把 theme ID 纳入等价性和高度缓存键，主题变化时旧 widget 被替换，并使用对应的 Mermaid `default` 或 `dark` 配置重新渲染。其他 widget 的高度缓存同样按源码和 theme ID 隔离。

## 应用壳布局

标题栏与编辑区共享 `--editor-bg`。侧栏使用 `--surface-bg`，跨过标题栏网格行从窗口顶部延伸到底部；主标题栏只覆盖侧栏右侧的编辑区，文档标签直接占用标题栏左侧空间，右侧保留新建、侧栏、源码模式、主题和设置图标。文档状态不再占用跨越侧栏和正文的独立 grid 行，也没有单独背景或顶部分割线；它位于 `editor-surface` 右下角的固定状态层，编辑器为该层预留高度，因此状态文字不会遮挡正文。状态层默认 `pointer-events: none`，只展示当前编辑模式与活动文档字符数。

内嵌标题栏的标签区展示可序列化 `DocumentTab` 元数据，关闭按钮始终透明且只用图标表达。已保存标签的右键事件把路径还原为 `WorkspaceNode`，并复用文件树同一菜单定义；未保存标签不会伪造文件操作。`DocumentSessionManager` 在 Vue/Pinia 外持有每标签的 `EditorState`、DocumentSync、outline、文档位置锚点和 WidgetGeometryRegistry；全应用只有一个 `EditorView`，切换标签时用 `setState` 保存/装入对应状态，并核对 document-context Facet 中的文档 ID。若异步回调留下了错误绑定，重新选择当前标签会强制恢复其独立状态，错误状态也不会写回其它会话；位置仍以文档位置 effect 对齐，不存取像素 `scrollTop`。关闭标签会释放同步对象、Rust Rope/watcher 和整个几何 registry。

原生菜单、标题栏按钮和键盘事件统一调用 `CommandRegistry`，覆盖新建、打开、保存、另存为、关闭、撤销/重做、侧栏、主题、源码模式和设置。Tauri 菜单只发送稳定 command ID，不直接实现另一套业务逻辑。

## 会话与草稿恢复

`PersistedAppSession` 带显式 schema version，保存工作区、标签顺序、活动标签、selection、文档锚点、UI 设置和草稿引用。元数据写入 Tauri app-data 的原子 JSON 文件；dirty 正文由 Rust 直接从 Rope 原子写入独立草稿。恢复时先比较持久化磁盘哈希与当前文件哈希，再把草稿装入原 document ID；缺失文件或哈希变化以 conflict 标签恢复，不静默覆盖磁盘。未知 schema 整体拒绝，不做部分恢复。

右上角主题按钮只修改 Pinia 的 `themeId`。Vue 将新 ID 应用到根元素，并通过 CodeMirror theme Compartment reconfigure 当前 `EditorView`；该操作不修改 Markdown、selection 或 history，也不创建第二份编辑器状态。

## 侧栏与滚动条

Pinia 保存 `sidebarVisible` 和限制在 180–480px 的 `sidebarWidth`，默认宽度为 240px。桌面端分隔条使用 Pointer Events 与 pointer capture；拖动期间通过 `requestAnimationFrame` 合并宽度更新，结束时才写入本地持久化，并 composition-safe 地调用一次 `EditorView.requestMeasure()`。侧栏交互不 dispatch CodeMirror transaction，也不接触正文、selection 或 history。

窄窗口首次打开时侧栏默认收起，展开后以 overlay 覆盖在编辑器上方，背景按钮可关闭侧栏，不挤压正文。只有编辑器、目录和文档树拥有滚动条；表格、Mermaid 和块公式保持固定外框，内容必要时在框内缩放。捕获到原生 scroll 事件后仅临时添加视觉 class，并在 hover、键盘焦点或滚动活动期间显示滑块。实现不读取或修改 `scrollTop`，不设置稳定 gutter，并在 `prefers-reduced-motion` 下关闭淡入淡出动画，以保留系统 overlay scrollbar 行为。

## Workspace 与文档树

Rust `WorkspaceService` 按 Tauri window label 保存相互隔离的 session，每个 session 独占 canonical workspace root 和递归 `notify` watcher；动态窗口销毁时删除 session 并 drop watcher。所有列目录、创建、原子副本、重命名、移入系统废纸篓、系统默认打开、属性和文件管理器显示命令都先 canonicalize 目标或父目录并验证其位于 session root 内；`..`、绝对路径越界和指向 root 外的符号链接会被拒绝。目录读取一次只返回请求目录的直接子节点，默认过滤 `.git`、`node_modules`、`target`、点开头文件以及平台隐藏属性，目录排在文件之前。

watcher 把 create、remove、rename 和 modify 转换为包含新旧父目录的增量 `workspace-tree-event`。前端仅批量刷新已经加载且受影响的父目录，不重新读取整棵树。树节点缓存保留在 `SidebarPanel` 的组件状态中；Pinia 只保存 `sidebarTab`、`workspaceRoot`、`expandedDirectories`、`selectedTreePath` 及已有大纲元数据，不保存 Markdown 正文。

点击 Markdown 节点复用 `open_document`、`read_document_chunk` 和现有 CodeMirror 流式装载流程，切换前沿用未保存确认。活动文件或其祖先目录被 workspace 重命名时，Rust 使用结构化 `Path::strip_prefix` 计算新位置并 canonicalize，只更新 session、CodeMirror document context 和文件 watcher 的路径元数据，不替换 `EditorState`，因此 doc、selection 和 history 保持不变；活动文件被删除时标记外部冲突，不静默丢弃编辑内容。

文件树和已保存文档标签共同调用 `showWorkspaceNodeMenu`，因此打开、在新窗口中打开、新建文件/文件夹、创建副本、重命名、删除、显示属性、复制路径和打开文件位置只有一份菜单定义。标签触发重命名或删除后仍通过结构化 workspace event 更新全部相关 document session；菜单本身不保存正文副本。

## 源码模式

Pinia 只保存 `editorMode: "typora" | "source"`，正文始终由同一个 `EditorView` 的 `EditorState.doc` 持有。编辑模式使用独立 `Compartment` 重配置：Typora 模式安装 structural/visual decorations、atomic ranges 和 widgets；源码模式卸载这些扩展，保留 Markdown parser、syntax highlighting、history、selection、通用 keymap 和大纲跟踪，并增加行号、gutter 与等宽字体。

模式切换 transaction 不包含 `changes` 或 selection，不进入 history。切换前记录 CodeMirror 可见范围的首个文档位置，并通过 `EditorView.scrollIntoView` effect 在新布局中恢复源码锚点，不读取或修改 `scrollTop`。composition 期间切换请求由 composition guard 延迟到 `compositionend`；Typora 插件被 compartment 卸载后，已经排队的 decoration 微任务通过实例销毁标记退出，不再访问已移除的 StateField。

## 原生窗口交互

标题栏空白区域和文档标题保留 `data-tauri-drag-region`，鼠标主键按下时调用 `getCurrentWindow().startDragging()`，双击调用 `toggleMaximize()`。按钮、输入框、链接和显式标记为 no-drag 的控件在事件入口被排除；实现不监听 `mousemove`，也不手动设置窗口坐标。Tauri capability 仅增加 `core:window:allow-start-dragging` 和 `core:window:allow-toggle-maximize`。

## HTMLBlock 渲染

HTMLBlock 继续由 DOMPurify 清洗并在 Shadow DOM 内渲染，不允许脚本、iframe、表单控件和危险 URI。HTML widget 本身是无边框、无背景、无额外卡片 padding 的正文流 block；Shadow 根使用 `flow-root` 包住不可信内容的内部 margin，并继承语义主题变量。点击渲染结果通过同一 transaction reveal CodeMirror 源码，selection 离开 owner 后恢复渲染。图片、音视频加载或错误导致的高度变化统一走 composition-safe `requestMeasure()`。

## 表格创建与编辑

Typora 模式的 Enter keymap 识别仅包含空白和 pipe 的当前行；列数由外层 pipe 推导，使用一次 `changeByRange` transaction 生成 header、delimiter 和首个 body row。多光标只有在每个 range 都满足规则时才同时转换。CodeMirror selection 放在表格后的普通文档位置，`activeTableCellField` 只保存主表格的 `{tableFrom,row,column}` 并请求首个 input 聚焦，不保存任何 Markdown 或单元格文本。

表格 replacement 的非激活单元格渲染受限的加粗、斜体、删除线、行内代码和安全链接；点击单格后只把该格切换为受控单行 input，不使用 contenteditable。input 从当前 `EditorState.doc` 的 Lezer Table source range 构建，只替换对应 cell range，pipe 和反斜杠在写回时转义。composition 期间不 dispatch，`compositionend` 后只提交一次。Tab/Shift-Tab 在 cell 间移动；末格 Tab 使用 transaction 序列化并新增 body row。顶部固定预留工具栏只在表格激活后显示一个“调整”菜单和删除整表按钮；删除整表是一次可撤销 transaction。

表格工具栏使用图标按钮：左侧表格图标向上弹出上方/下方插入行、左侧/右侧插入列、删除当前行和删除当前列六项操作，右侧垃圾桶图标删除整表。非激活表格不显示工具栏，非激活单元格也不提供 hover 高亮；表格按容器宽度固定列宽并在单元格内换行，向上弹出的菜单不会被裁切。

## 图片与资产操作

图片活动态保留 CodeMirror 中可直接编辑的 Markdown 或安全 `HtmlImage` 源码，并在其后追加同一图片 widget 作为预览；所有缩放档位点击后都进入相同源码态，selection 离开 owner 后恢复为 replacement。独占一行的图片使用 block decoration，源码在预览上方，预览相对编辑区水平居中；行内图片保持行内语义。本地图片批量读取固有宽高，远程未知尺寸先使用 16:9 外框；外框按编辑区宽度、固有尺寸和缩放档位计算实际像素宽高，内部图片使用 `object-fit: contain`，不再依赖 CSS `zoom`。晚到的固有尺寸和错误态在滚动静止后更新稳定外框、写入 session geometry registry 并调用 composition-safe `requestMeasure()`，不 dispatch transaction，也不读取或修改 `scrollTop`。右键菜单使用 Tauri 原生 `Menu`，文件操作只传递文档 ID、当前图片源和用户选择，不把文件数据放入 Pinia 或 Vue。

`{width=60%}` 和 `{width=480px}` 继续由项目 Lezer Markdown extension 读取以兼容旧文档，但新的缩放操作不再写该语法。安全 `<img src="..." alt="..." style="zoom:80%;" />` 由专用 `HtmlImage` Lezer 节点解析，不扩展普通行内 HTML。Markdown `Image` 与 `HtmlImage` 共享 widget、路径操作和原生右键菜单；100% 序列化为 `![alt](path)`，其他锁定档位序列化为 `<img ... style="zoom:N%;" />`，渲染时把 zoom 转换为外框尺寸而不是浏览器缩放。切换表示形式使用一次可撤销 CodeMirror transaction，移除旧 width attribute，并立即请求 CodeMirror measure。

## 代码语言与控件

围栏代码语言由集中注册表维护规范 ID、别名、显示名和动态 loader。JavaScript、TypeScript、JSX、TSX、JSON、HTML、CSS、Vue、Java、Python、C、C++、Rust、Go、SQL、Shell、YAML、XML 和 Markdown 均按需加载，首屏 bundle 不静态导入语言实现；高亮只使用主题语义 CSS tokens。

代码块仍是同一个 CodeMirror 编辑表面。零尺寸绝对定位 widget 在围栏头部左侧持续显示语言 combobox、右侧持续显示纯图标复制按钮；复制范围只包含围栏正文，成功后按钮在 1.5 秒内切换为对勾，失败则使用错误色，语言选择精确替换或插入 `CodeInfo` 并进入 history。combobox 支持鼠标、上下方向键、Enter 与 Escape。控件覆盖在固定围栏行盒上，状态反馈不改变 block 高度；代码首尾边界使用不影响行高的视觉分隔，不增加垂直 padding 或边框高度。全局 `EditorView.mouseSelectionStyle` 覆盖 CodeMirror 默认三击行为，使选区停在当前行 `line.to`，不把换行符和下一行开头纳入选区。Typora、大纲和脚注的延迟刷新会验证当前 `EditorState` 身份，防止标签切换后的过期回调污染另一个会话。

普通输入继续使用 25ms 增量解析预算；带 `input.paste` user event 的 CodeMirror transaction 会在重建 changed top-level blocks 前确保本次受影响范围的 Lezer 语法树完整，从其他文档粘贴的标题、表格、代码块和媒体因此在同一刷新周期渲染。粘贴仍是单次可撤销正文 transaction，不额外修改 selection 或 history。

Rust `AssetService` 从 `DocumentManager` 获取已 canonicalize 的文档目录。读取、重命名、移动、复制、剪切和粘贴都验证现有源文件及目标父目录仍位于允许根内，拒绝 `..`、绝对路径越界和符号链接逃逸。复制先写入同目录临时文件、`sync_all`，再以不覆盖目标的原子 persist 完成；重命名和移动不覆盖已有文件。远程导入只允许 HTTP/HTTPS，最多 3 次重定向、5 秒连接超时、12 秒总超时、32 MiB，并只接受 PNG、JPEG、GIF、WebP、AVIF 和 BMP MIME。

每个成功的写文件操作返回操作 ID 和新的 Markdown 相对路径。前端用带注解的 CodeMirror transaction 更新 URL；常驻 ViewPlugin 在 Mod-Z/Shift-Mod-Z transaction 中识别对应路径回退，并串行调用 Rust `undo_asset_operation` / `redo_asset_operation`。Rust 日志保存复制内容或移动路径及 applied 状态，因此 Markdown 回退后旧路径重新有效，重做后新路径再次有效；外部冲突会拒绝覆盖并向状态层报告错误。

## 标题规范

标题只使用 Lezer 标准 ATX/Setext H1–H6 节点，不定义 H7。字号、固定行盒、字重、字体和颜色全部引用主题变量；标题与标题内链接都没有下划线或底边框，层级由字号与字重区分。标题 mark 不引入影响 CodeMirror 高度图的垂直 margin 或可变行高。

## 外部文件变化

打开或首次保存文件后，Rust 使用 `notify` 监听所在目录。事件经过短暂合并后计算 BLAKE3 内容哈希；哈希与打开/保存版本不同才通知前端，相同内容及重复事件会被忽略。前端不会自动覆盖当前编辑状态，而是显示冲突标记，提供明确的重新载入入口，并在覆盖保存前再次确认。

## 本地图片

编辑器通过 Facet 保存当前文档 ID 和文件路径，不进入 Pinia。可见的本地图片 Widget 才通过 `read_document_asset` 请求二进制内容，Rust 在规范化路径后验证资源仍位于当前 Markdown 文件目录内，并拒绝符号链接或 `..` 逃逸以及超过 32 MiB 的文件。前端把原始 IPC 响应转换为 Blob URL，并使用最多 128 项的缓存避免滚动时重复读取；因此无需向 WebView 开放通用文件协议。

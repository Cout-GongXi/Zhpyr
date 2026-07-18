# 编辑器内核架构

## 架构原则

Markdown 是唯一用户数据源。交互中的正文只存在于 CodeMirror
`EditorState.doc`；Rust Rope 保存同一 revision 流的后端镜像并负责分块读取、增量编辑与原子保存。Vue 3 和 Pinia 只保存界面、标签和会话元数据，不保存正文副本。

Zphyr 的所见即所得内核是仓库内私有包
`packages/atomic-editor`。它 fork 自 Atomic Editor 0.6.2
（上游提交 `b6ed65f01bde4510031bc7a495520bc1a7688c66`），保留 MIT
许可和上游说明，但不包含 React wrapper 或 demo。产品需要的新能力直接修改该
fork，不在 Vue 层叠加另一套 Markdown parser、Decoration 或 Widget。

## 模块边界

| 模块 | 责任 | 不拥有 |
| --- | --- | --- |
| `packages/atomic-editor` | Markdown parser、live preview、文档索引、脚注、表格/代码/图片 Widget、IME 边界、Atomic 命令和平台 Facet | Vue 状态、文件 I/O、Rust revision |
| `src/editor/core` | 创建共享 `EditorView`/`EditorState`、主题与模式 Compartment、load annotation、change listener | WYSIWYG 语法实现 |
| `src/editor/atomic-platform.ts` | 把 Atomic 的图片、外部链接、确认框和剪贴板能力接到 Tauri/Naive UI 服务 | Markdown 正文 |
| `src/components`、`src/ui` | Naive UI 应用外壳、设置、树、标签、下拉菜单和统一反馈服务 | Atomic DOM、Markdown 正文 |
| `src/session/document-session-manager.ts` | 每标签独立 `EditorState`、history、selection、document identity 和 sync | 第二份正文 |
| `src/editor/sync` | UTF-16 坐标、revision batching、失败恢复和 flush | 预览 DOM |
| `src-tauri/src/document.rs` | Rust Rope、编码、分块读取、资源读取、增量编辑和原子保存 | 编辑器 UI |

根依赖树只提供一份 CodeMirror/Lezer 实例，Vite 对这些包显式 dedupe。

## 数据流

```text
打开文件
Rust 文件流 -> Rust Rope -> 256K 字符分块 -> load transaction -> EditorState.doc
                                                    (无 history/dirty/sync)

用户编辑
DOM/Atomic command -> CM transaction -> EditorState.doc
                                  -> UTF-16 edits + revision -> Rust Rope
                                  -> dirty/session metadata

保存
flush pending revisions -> Rust Rope atomic writer -> disk
```

所有普通输入、表格行编辑和图片缩放都是标准 CodeMirror transaction，因此共用撤销历史和 Rust 增量同步。任何代码都不得在每次按键调用 `doc.toString()`。

大纲标题和脚注引用/定义由 Atomic `StateField` 从同一 `EditorState.doc` 派生。普通编辑只映射未改动条目并重扫受影响行及相邻行；增删围栏边界时才回退到全文索引重建。Vue 侧只接收当前标签的只读大纲快照，不解析 Markdown，也不保存正文副本。

## Atomic live preview

Atomic 的行内 Decoration 只覆盖 `visibleRanges` 加 2,000 字符 overscan。
文档、selection、focus 和 viewport 变化只遍历该范围，成本不随 10–20MB
全文长度线性增长。尚未解析的区域显示原始 Markdown，仍可立即编辑。

Lezer 后台解析每个 idle slice 的名义预算为 2ms。语法树每推进 64KiB 才发布一次
growth effect。表格和图片的 block DecorationSet 保存 `parsedThrough`，growth
时只追加新解析区间，不重新扫描已经处理的全文前缀。图片解码和表格 DOM 仍由
CodeMirror 虚拟化，只在对应块进入挂载范围时发生。

composition 期间，行内 Decoration 只通过 `ChangeSet` 映射，不遍历语法树；
`compositionend` 后用微任务刷新一次。表格 contenteditable 同样在组合输入结束前
不提交或重建 DOM。编辑模式切换也延迟到 composition 结束。

## 表格

Atomic 表格是内核 StateField 提供的 block replacement。单元格编辑只序列化并替换
当前 Markdown 行，不按键重写整表；结构操作才序列化整张表。GFM `:---`、`:---:`、
`---:` 对齐标记无损往返。表格聚焦后显示固定占位工具栏：当前列对齐、确认式 10×10
尺寸调整和删除全部提交 Markdown transaction，并共用 Undo/Rope revision。表格使用固定
宽度布局，单元格和源码模式都换行显示，不产生横向滚动。Tab、Shift-Tab、Enter 和
右键菜单也在 Atomic 内完成，不存在 Vue 表格浮层或旧 controller。

## 代码块

普通 fenced code 的头部由 Atomic `codeBlockEditing` 视口插件生成。语言输入只修改 opening
fence 的第一个 info token，并保留后续 suffix；候选只是输入辅助，未知标识仍可保存。
围栏的嵌套解析使用 CodeMirror 官方 `@codemirror/language-data` 的
`LanguageDescription` 注册表，143 种上游语言按需加载；Atomic 额外把 `env`/`dotenv`
映射到官方 properties grammar。语言提示与 Markdown `codeLanguages` 使用同一注册表，
不会出现“提示可选但不能高亮”的两套清单。
复制操作通过平台 Facet 读取同一 `EditorState.doc` 的 fence 内范围，不保存第二份代码。
头部 Decoration 只扫描 `visibleRanges`，语法色由 Atomic highlight tags 消费当前
`ThemeDefinition` 的 CSS token；Mermaid 围栏由 rich preview 独占。围栏正文背景直接使用
主题文档背景，四周边框由同一主题前景/背景 token 混合生成；首尾正文行承担可测量的
等行距 padding 和底部圆角。所见即所得模式使用浏览器文字级选区，正文、代码和隐藏围栏
都不会绘制跨行矩形空白；源码模式才启用 CodeMirror `drawSelection()`，保留矩形/多选区能力。
只有 opening/closing 相邻、尚无正文行的围栏属于 pending
状态：WYSIWYG 保留其原始 Markdown，允许直接输入 info token；在 opening 行末按 Enter
会通过 CodeMirror transaction 插入唯一空正文行，此后才挂载头部并隐藏围栏。渲染后正文
第一行行首的 Backspace 由 Atomic 高优先级 keymap 拦截，语言 token 只能通过头部输入框
修改。源码模式卸载头部并完整显示 opening fence、info string、正文和 closing fence。

## Vue 与 Naive UI

应用层的按钮、输入、选择、开关、滑块、标签、树、弹窗、消息和右键菜单使用显式导入的
Naive UI 组件。根 Provider 统一注入中文 locale、明暗基底和主题 overrides。结构性 HTML、
Tauri 系统文件对话框/应用菜单以及 Atomic Widget 内部的最小 DOM 控件不属于这一层；尤其
不会为每张表格或代码块创建 Vue 子应用。

Paper、GitHub Light、Editorial、GitHub Dark、Catppuccin Macchiato 与 Midnight Ink 注册在
`src/theme.ts`。同一 `ThemeDefinition` 同时生成应用/编辑器 CSS Variables、Atomic Widget
语义变量与 Naive UI overrides，并包含正文/标题字体栈、H1–H6、行高、阅读宽度、段落节奏、
引用风格和代码排版。浅色与深色主题选择分别保存，标题栏只切换 color mode。会话 schema v5
将旧六主题 id 映射到新注册表。用户指定或导入字体优先于主题字体；选择“系统默认”时才使用
主题推荐的中英文回退栈。主题、字体、缩放、侧栏或表格尺寸变化后执行受控
`requestMeasure()`。主题扩展规则见 `docs/theme-authoring.md`。

默认字体选项都是操作系统字体栈。导入字体由 Rust 校验独立 TTF/OTF 结构和 64MiB 上限，
按内容哈希原子复制到应用数据 `fonts/` 并保存非二进制 metadata；前端通过 `FontFace`
注册，设置值只保存 `imported:<fontId>`。字体加载完成后重新测量 CodeMirror，并同步作用于
源码、WYSIWYG、标题、表格和 HTML Shadow DOM。删除当前字体或加载失败时先回退系统字体。

## 图片

远程图片直接懒加载。本地图片通过 `AtomicDocumentContext` 取得 document ID，
调用 Rust `read_document_asset` 和批量 metadata 命令；Rust 会 canonicalize 路径、
限制资源位于 Markdown 文件目录内并拒绝超过 32MiB 的资源。前端使用最多 128 项的
Blob URL 缓存。

图片右键缩放菜单由 Atomic Widget 自己提供。100% Markdown 图片缩放后写回安全
`<img src="…" alt="…" style="zoom: N%">`，Atomic 同时解析并渲染该表示；正文仍然
只是 Markdown/HTML 文本，没有独立图片模型。缩放后的 HTML 源码不再被 block Widget
永久替换：非活动时只做视口 Decoration 隐藏，点击图片会把 selection 移入同一范围并在
预览上方恢复源码。图片 Widget 使用正文列宽的居中容器；右键不会移动 selection 或提前
揭示源码，缩放事务完成后请求一次受控测量，保证改写为 HTML 后预览继续存在且保持居中。
挂载到 `document.body` 的 Atomic 图片菜单读取根主题 token，因此明暗主题与编辑器内
Widget 保持一致。

## 大纲与脚注

Atomic 文档索引同时识别 ATX/Setext 标题、脚注引用和脚注定义，并排除围栏代码与缩进代码中的伪标题/伪脚注。每个标签的索引跟随其不可变 `EditorState`，切换标签时共享 `EditorView` 会发布目标标签快照。侧栏的“文件/大纲/搜索”切换只是 Atomic API 的 UI 消费者；点击标题或搜索结果通过 CodeMirror selection 和滚动 effect 定位。搜索结果从活动 `EditorState.doc` 即时派生，只保存范围、行号和短预览，不复制完整正文。

WYSIWYG 模式把非活动的 `[^label]` 和 `[^label]:` 替换为 Atomic Widget。引用点击跳到定义，定义点击返回原位置；缺失定义与重复定义显示错误状态。光标进入语法范围时恢复原始 Markdown，以便直接编辑。源码模式不安装这些 Decoration，但复用同一索引和正文。

## 图片资产事务

图片输入属于 Atomic 内核能力。`imageAssetEditing` 接管 WebView 图片粘贴与 DOM 拖放，文件选择和 Tauri 原生文件拖放通过 `AtomicPlatformServices`/`insertImagePaths` 进入同一条路径。Atomic 在资产写入成功后才提交 Markdown transaction；多图导入任一项失败时，按逆序撤销已写入文件，不产生半完成 Markdown。插入、重命名、移动和“复制到 assets”会记录 Markdown 范围与 Rust operation id，CodeMirror history 执行 undo/redo 时，Atomic 同步调用文件级 undo/redo。源码模式和所见即所得模式共享这一历史插件，不因模式切换丢失事务关联。

Vue 不解析图片语法，也不直接修改正文。它只实现文件选择、输入对话框和 Tauri 调用，并把原生拖放的物理坐标换算为 Atomic 文档位置。图片右键菜单、Markdown/HTML 图片序列化、缩放和源码替换都位于 `packages/atomic-editor`。Rust 将导入写入文档同级 `assets/`，负责唯一命名、临时文件原子落盘、目录同步和外部冲突检测。系统剪贴板未向 DOM 暴露 File 时，平台 Facet 使用 Tauri clipboard image API 读取 RGBA、编码为 PNG，并以 UUID 文件名进入相同资产事务。导入仅接受 PNG/JPEG/GIF/WebP/AVIF/BMP：同时检查扩展名、真实文件签名和可解析尺寸，单文件不超过 32MiB、单边不超过 32,768 像素、总像素不超过 1 亿；文件操作历史限制为 128 项。远程图片继续限制为 HTTP(S)、3 次重定向、连接/总超时及相同大小与格式校验。

## 数学、Mermaid 与安全 HTML

数学语法是 Atomic fork 自己的 Lezer Markdown extension：单 `$…$` 形成 `InlineMath`，独占行的 `$$` 围栏形成 `BlockMath`。行内公式 Decoration 只扫描视口加 2,000 字符；块公式、`mermaid` 围栏和 `HTMLBlock` 由 Atomic `StateField` 保存增量 descriptor，并生成 block replacement。光标进入块时撤下 Widget、恢复同一段 Markdown 源码，编辑不会经过独立富文本模型。

KaTeX 与 Mermaid JavaScript 只在对应 Widget 挂载时动态载入。快速滚动中 Mermaid Widget 未稳定挂载 120ms 就会取消任务；超过 512KiB 的文档默认将块公式和图表显示为“渲染/编辑源码”占位，只有用户显式选择才启动重型排版，行内公式仍自动渲染，从而不把块级解析与布局放进大文件滚动关键路径。已渲染 SVG 使用 32 项 theme/source LRU 缓存。KaTeX 输入分别限制为 16KiB/64KiB，Mermaid 与 HTML 块限制为 512KiB，超限内容保持可编辑源码并显示轻量错误占位。主题通过 Atomic color-scheme Facet 进入 Widget；切换主题不修改正文或历史。

安全策略属于 Atomic 内核而不是 Vue：

- KaTeX 使用 `trust: false`、`throwOnError: false`、有限 `maxExpand`/`maxSize`；
- Mermaid 使用 `securityLevel: "strict"`，串行应用全局配置，并在 Shadow DOM 内显示 SVG；
- HTML 先经过 DOMPurify HTML profile，禁用脚本、样式表、iframe、object、表单、交互控件和媒体标签，移除危险属性、data attribute、`srcset` 与不安全 URL；内联样式只保留文字、间距、边框、颜色和受限尺寸，并拒绝 URL、表达式、定位、动画及 CSS 变量；
- HTML 在无卡片外框的 Shadow DOM 自然文档流内显示；相对图片通过当前 `AtomicDocumentContext` 和安全资产读取服务解析，外部链接只交给 `AtomicPlatformServices.openExternal`，不允许 WebView 默认导航；
- 单独的安全 `<img style="zoom:…">` 仍由 Atomic 图片模块负责，避免 HTML 与图片 Widget 重叠。

## 源码模式与多标签

`editorMode` 只允许 `"wysiwyg" | "source"`。同一 `EditorState` 通过
Compartment 卸载或安装 Atomic preview；源码模式增加行号和等宽字体。切换不修改
正文、selection 或 history。活动标签直接在共享 `EditorView` 上 dispatch reconfigure
transaction，并以当前主 selection 产生 `EditorView.scrollIntoView` effect；布局变化后光标
定位到视口中央，而不是用切换前的可视区顶部作为近似锚点。composition 期间仍延迟切换。

全应用复用一个 `EditorView`。每个标签持有自己的不可变 `EditorState`、
DocumentSync 和文档位置锚点，切换时使用 `setState`。document-context Facet
阻止过期异步回调污染另一个标签。会话 schema v5 兼容迁移 v1/v2 的 `typora`、明暗模式、
`restoreLastSession` 和默认目录设置，并把 v3 的旧主题 id 映射到当前六主题注册表；所有迁移
都原样保留标签、位置和 dirty draft。运行时不再读取旧字段。四种启动行为只决定恢复哪些
已有 metadata；Pinia 和持久化元数据都不保存正文。

原生菜单和全局快捷键共享 `AppCommandId` 注册表。行内格式、标题、列表、引用、表格、公式和代码块命令只向活动 `EditorView` dispatch 单个 transaction，因此共用 history、dirty 标记和 Rope revision。前端把可用性、选区、history、侧栏、主题及最近文件组成轻量菜单状态；Rust 为当前聚焦窗口重建系统菜单并仅向该窗口发送菜单事件，避免多窗口同时执行命令。

顶部文档标签使用 Naive UI Tabs，但宽度由标题栏实际可用空间计算：每个标签限制在
88–172px，数量增加时等宽收缩，超出最小宽度后交回 Tabs 的滚动导航。标题文本自身
`min-width: 0` 并使用 ellipsis，关闭按钮不参与压缩。macOS 侧栏折叠后单独预留原生
traffic-light 区域；Windows 不增加该偏移。

关闭单标签沿用逐文档确认；关闭右侧/全部标签先统一决定全部保存、全部不保存或取消。
“全部保存”先完成所有目标的保存，再开始释放任何 session，避免保存失败造成部分关闭。
最后一个标签关闭后共享 EditorView 切换到空白只读 EditorState，旧文档不可继续编辑。

工作区文件夹不使用 `NTree.on-load` 或双击切换。名称单击与 Naive UI 箭头的 expanded-key 意图
都汇入同一受控状态机；Vue 维护 expanded key、节点级 loading、每路径一个共享 Promise 和
本次加载后的展开意图，加载期间再次单击只取消意图。工作区切换、
刷新和文件系统事件递增 generation，迟到结果不能覆盖新树；拖拽悬停展开复用同一入口。

标题栏、标签、翻页控制和快捷按钮统一为 28px。标签拖出窗口时，源窗口先 flush 当前
revision，在 Rust 侧登记只包含文档身份和标签元数据的一次性 handoff；目标窗口复用同一
DocumentManager Rope 流创建新的 EditorState，确认完成后源窗口才分离旧 session。该流程
不会在 Pinia 或 Vue 中保存第二份 Markdown 正文。
桌面窗口不设置最小宽度。视口小于 760px 时侧边栏切换为覆盖层，编辑容器捕获侧栏外的
指针操作并立即收起侧栏，使极窄窗口仍可快速回到文档内容。

自动保存通过单一 Promise 队列串行执行。已有路径且无外部冲突时，先 flush revision 再由
Rust Rope 原子保存；保存期间若文档继续变化，只把已确认版本视为较早版本并保留 dirty。
未命名文档、外部冲突和 I/O 失败只更新恢复草稿，不隐式弹出另存为或覆盖外部修改。

## 大文件加载与性能门槛

Rust 以 Rope 流式解码文件。前端加载期间使用只读 source 配置，完成后一次切到
Atomic WYSIWYG，避免每个 256K 分块反复构造 block preview。load transaction 不进入
history、不标 dirty，也不回传 Rust。

固定基准要求 20MiB 文件：

- 5 秒内进入可编辑状态；
- 同步输入 transaction P95 不高于 32ms；
- 连续滚动不出现超过 100ms 的 long task；
- renderer heap 不高于 512MiB；
- 滚动无反向锚点、正文丢失或跨标签异步污染。

`npm run benchmark:atomic` 在真实 Chromium 中生成 1/10/20MiB fixture，执行加载、
双向滚动、主题/宽度变化和输入采样。WebView 滚动事件按动画帧合并一次 `requestMeasure()`，
使 CodeMirror 高度图和虚拟视口在快速滚动中同步，不在正文区域暴露未绘制空白。

## 当前功能边界

当前 Atomic 内核提供标题、强调、链接、列表、任务框、引用、代码块头部、表格对齐与
尺寸工具、图片、脚注、大纲、数学、Mermaid、安全 HTML、源码模式、本地图片、主题、
IME、多标签和大文件基础。后续编辑能力仍必须直接进入 Atomic fork 与平台 Facet，不能
恢复旧 WYSIWYG 或建立应用层 hack。

## 前后端增量协议

每个文档事务获得递增 revision；同一事务内多处编辑共享 revision，坐标相对于事务
开始时的文档。JS/CodeMirror 坐标使用 UTF-16 code unit，Rust 验证坐标不落在代理对
中间后转换为 Rope char index。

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

Rust 按 revision 分组并从后向前应用 edits。失败批次保留到显式 flush；保存不得越过
同步失败。响应丢失时前端读取后端 snapshot，只重放尚未确认的 revision。

## 平台与安全

Tauri、Vue 3、CodeMirror 6 和 Rust Rope 保持不变，支持 macOS 与 Windows。
Workspace、文件 watcher、原子保存、路径 canonicalization 和系统菜单仍由 Rust/Tauri
提供。Zphyr 不引入 ProseMirror、Milkdown 或第二份文档模型。
桌面 bundle 声明 `.md`/`.markdown` 文件关联；single-instance 回调只接受这些扩展名，
并把后续系统打开请求发送给当前聚焦窗口。工作区移动在 Rust 内验证根目录、目标冲突和
目录循环，成功后沿用 rename 事件更新标签路径。

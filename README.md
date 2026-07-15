# Zphyr

Zphyr 是面向 macOS 与 Windows 的高性能桌面 Markdown 编辑器。它以 Markdown 为唯一内容真源，在同一个 CodeMirror 6 编辑状态中提供 Typora 式所见即所得与源码模式，并通过 Tauri/Rust Rope 支撑大文件、增量保存、工作区和本地资产能力。

项目坚持当前架构，不迁移 Electron 或 ProseMirror。中文 IME、selection、undo history 与增量 revision 是编辑内核的稳定边界。

## 功能矩阵

| 领域 | 当前能力 |
| --- | --- |
| Markdown 编辑 | 标题、强调、链接、列表、任务、引用、行内/围栏代码、表格、图片、公式、Mermaid、HTML、脚注与大纲 |
| 编辑模式 | 同一 `EditorView` 内切换 Typora/源码模式，正文、selection 与 history 不复制 |
| 多标签与恢复 | 每标签独立 `EditorState`、undo/revision/dirty/conflict/outline/几何；app-data 元数据与 Rust Rope 原子草稿恢复 |
| 输入与历史 | 中文 IME composition 保护、多选区、可撤销格式命令、列表/引用续写、表格键盘编辑 |
| 文件 | 文件选择、编码检测、Rope 分块载入、32ms 增量同步、UTF-8 原子保存、外部变更哈希去重 |
| 工作区 | 文件树、增量 watcher、创建/重命名/复制/废纸篓、系统打开与属性、路径越界防护 |
| 媒体与代码 | 相对本地图片安全读取与资产操作、多语言按需高亮、KaTeX、Mermaid、净化后的 HTML |
| 外观 | light/dark 语义主题、可调侧栏、原生窗口拖动、状态栏、透明活动滚动条 |
| 性能 | Lezer 增量解析、受影响 Markdown block 重建、全文持久几何 Decoration、大文档基准 |

原生菜单、界面按钮和快捷键共用一个命令注册表；首轮设置覆盖主题、字体、默认编辑模式、侧栏与会话恢复。

## 架构

```text
Vue application shell / Pinia serializable UI state
                      │
             one CodeMirror EditorView
                      │
       EditorState.doc (Markdown single source)
          │                         │
Lezer + Typora Decorations     32ms UTF-16 edits
          │                         │
 stable browser geometry      Tauri command boundary
                                    │
                         Rust DocumentManager / Rope
                                    │
                     atomic files, watcher, workspace
```

- Vue 只负责应用壳与可序列化 UI 状态，不保存正文副本。
- CodeMirror `EditorState.doc` 拥有正文、selection 和 undo history；Lezer 只增量解析受影响范围。
- Rust Rope 是带 revision 的持久化镜像，用于分块载入、后台能力和原子保存，而不是第二套 UI 状态。
- 所有位置协议使用零基行号与 UTF-16 列，Rust 拒绝落入代理对中间的坐标。
- 本地资产与工作区路径在 Rust 侧 canonicalize，并限制在文档目录或工作区根内。

更完整的设计与安全边界见 [docs/architecture.md](docs/architecture.md)。

## 开发

前置条件：Node.js 22、稳定版 Rust、Tauri 2 对应平台依赖。macOS 使用 Xcode Command Line Tools；Windows 使用 WebView2 与 MSVC Build Tools。

```bash
npm ci
npm run hooks:install
npm run dev
```

启动桌面应用：

```bash
npm run tauri dev
```

完整质量门禁：

```bash
npm run typecheck
npm run test:run
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run docs:check
```

生成约 20 MiB 的本地性能文档并运行核心基准：

```bash
npm run fixture:large
npm run benchmark:core
```

Vitest 仅扫描本项目的 `tests/**/*.test.ts`。功能代码、功能配置或依赖清单变化必须在同一提交中包含 `docs/changes/*.md`；规则见 [AGENTS.md](AGENTS.md) 与 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 滚动稳定性原则

- 会影响字体度量、宽度、换行、padding 或高度的 layout/structural Decoration 必须对全文持久存在。
- 滚动及 `viewportChanged` 不得创建、删除、dispatch 或重建任何影响 CodeMirror 高度模型的 Decoration。
- viewport 层只能绘制不改变几何尺寸的颜色、背景等效果。
- 图片、公式、Mermaid、HTML 与表格必须使用稳定外层尺寸；异步状态切换不得反向推动可见内容。
- 垂直间距必须进入 CodeMirror 高度模型，不使用动态 `.cm-line` padding 或未测量的外边距。
- 位置恢复使用文档锚点，不读取或写回像素 `scrollTop`。

## 平台支持

| 平台 | 状态 |
| --- | --- |
| macOS | 首轮正式目标；Apple Silicon 与 Intel 由 Tauri/Rust 工具链构建 |
| Windows 10/11 | 首轮正式目标；使用系统 WebView2 |
| Linux | 当前不作为发布目标；核心代码尽量保持可移植 |

## 路线图

- 持续扩展会话 schema 迁移、冲突差异查看与跨窗口标签协作。
- 扩展 Chromium 真滚轮矩阵到更多平台 WebView 与超宽表格/复杂 HTML 组合。
- 后续：主题编辑器、图片上传、拼写检查与自动更新。

## 参考项目与许可

`milkup-main/` 是本地、被 Git 忽略的 MIT 参考项目。Zphyr 仅借鉴其产品信息架构和交互思路，不直接复制源码，也不将该目录打包或提交。

Zphyr 当前处于早期开发阶段；发布许可将在首次公开发行前明确。

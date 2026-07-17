# Zphyr

<p align="center">
  <img src="src-tauri/icons/icon.png" width="128" height="128" alt="Zphyr icon">
</p>

<p align="center">
  <strong>专注、快速、Markdown 原生的桌面写作工具</strong>
</p>

<p align="center">
  <a href="https://github.com/Cout-GongXi/Zhpyr/releases/latest">下载 v1.0.0</a>
  ·
  <a href="docs/architecture.md">架构说明</a>
  ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

Zphyr 是面向 macOS 与 Windows 的现代 Markdown 编辑器。它以 Markdown 作为唯一用户数据源，在同一个 CodeMirror 6 `EditorState` 中提供所见即所得与源码模式，并通过 Rust Rope 处理大文件、增量同步和原子保存。

当前发布的 v1.0.0 是完整修订版：在完成 Atomic Editor 干净迁移的基础上，补齐了中文右键菜单、Markdown 文件关联与拖放、多窗口标签移交、剪贴板图片、侧边栏文件操作、可靠的标签关闭和代码围栏输入体验。旧 CodeMirror WYSIWYG 实现已移除，仓库内维护的 Atomic Editor 是唯一所见即所得核心；应用继续使用 Tauri 2、Vue 3 和 Naive UI，不引入 ProseMirror、Milkdown 或第二份文档状态。

## 下载

前往 [GitHub Releases](https://github.com/Cout-GongXi/Zhpyr/releases/latest) 下载对应平台安装包：

| 平台 | 安装包 | 架构 |
| --- | --- | --- |
| macOS | `.dmg` | Apple Silicon（aarch64） |
| macOS | `.dmg` | Intel（x86_64） |
| Windows | `-setup.exe` / `.msi` | x86_64 |

v1.0.0 安装包由 GitHub Actions 从本仓库的 `v1.0.0` 标签构建，当前没有商业代码签名证书：

- macOS 首次启动时，可能需要右键 Zphyr 选择“打开”，或在“系统设置 → 隐私与安全性”中允许启动。
- Windows 可能显示 Microsoft Defender SmartScreen 提示，请确认安装包来自本仓库的正式 Release。
- Windows 运行依赖 Microsoft Edge WebView2；受支持的现代 Windows 通常已预装。

## 核心能力

- **Markdown 原生**：Markdown 始终是唯一可编辑数据源，预览、表格、图片和代码块都由当前 transaction 派生。
- **Atomic 所见即所得**：标题、强调、链接、列表、任务框、引用、脚注、表格、图片、数学公式、Mermaid 和安全 HTML 块在编辑面中直接呈现。
- **源码/所见即所得无缝切换**：复用同一个编辑器状态、选择区与历史记录，切换后准确定位当前光标。
- **大文件支持**：Rust Rope、UTF-16 增量同步、视口级 Decoration、渐进语法树与懒挂载 Widget 面向 10–20MiB Markdown。
- **表格编辑**：固定宽度自动换行、列对齐、10×10 尺寸选择器、键盘导航、删除与完整撤销/重做。
- **现代代码块**：直接输入围栏语言并按 Enter 渲染，支持 140+ 按需加载语言、语言补全、主题化语法高亮和一键复制。
- **图片资产工作流**：文件选择、拖放与剪贴板导入，支持居中预览、缩放以及 `assets/` 管理。
- **工作区与多标签**：文件树、大纲、独立标签历史、关闭右侧/全部标签、冲突检测、dirty 草稿和会话恢复。
- **桌面文件集成**：可从 Finder/Explorer 使用 Zphyr 打开 Markdown、将 `.md` 拖入当前窗口，并把标签无损移到独立编辑窗口。
- **主题与外观**：六套浅色/深色主题、系统字体、字号和独立文档缩放，Naive UI 控件随主题统一变化。
- **桌面文件安全**：原子保存、外部变更检测、自动保存策略和未命名恢复草稿。

## 编辑体验

### 表格

创建合法的 GFM Markdown 表格后，点击表格即可显示工具栏。工具栏支持调整总行列数、设置当前列左/中/右对齐以及删除整张表格。单元格长文本始终换行，不会产生横向滚动条。

### 代码块

输入三个反引号后可继续直接输入 `java` 等语言，按 Enter 时 Zphyr 创建一行空正文并切换为代码块。渲染后顶部左侧仍可编辑语言，右侧按钮复制围栏内代码；未知语言也可保留。语法颜色由当前 Zphyr 主题定义，Mermaid 围栏继续使用图表预览。

### 图片

通过“编辑 → 插入图片”、`Shift+Cmd/Ctrl+I`、拖放或剪贴板导入图片。保存过的文档会将资源写入相邻 `assets/` 目录；右键图片可缩放、重命名、移动、显示位置或复制到资产目录。
剪贴板图片使用随机 UUID 文件名，避免多次粘贴覆盖已有资源。

### 文件树与窗口

侧边栏支持原位新建、重命名以及拖动文件和文件夹。将 Markdown 文件拖入窗口会在标签中打开；若只有一个干净的空白 `未命名.md`，该标签会被替换。标签右键可关闭右侧或全部标签，批量处理未保存内容时只询问一次。把标签拖出窗口会将同一 Rope 文档会话移交到新的完整编辑窗口，未保存内容无需先落盘。

### 大纲与脚注

左侧大纲由 Atomic 增量文档索引生成，可跳转到任意标题。脚注引用与定义支持双向跳转，索引状态跟随各自标签页的不可变编辑器状态。

## 快捷键

| 功能 | macOS | Windows |
| --- | --- | --- |
| 新建文档 | `Cmd+N` | `Ctrl+N` |
| 打开文档 | `Cmd+O` | `Ctrl+O` |
| 保存 | `Cmd+S` | `Ctrl+S` |
| 另存为 | `Cmd+Shift+S` | `Ctrl+Shift+S` |
| 插入图片 | `Cmd+Shift+I` | `Ctrl+Shift+I` |
| 关闭标签 | `Cmd+W` | `Ctrl+W` |
| 撤销 | `Cmd+Z` | `Ctrl+Z` |
| 重做 | `Cmd+Shift+Z` | `Ctrl+Shift+Z` |
| 设置 | `Cmd+,` | `Ctrl+,` |

系统剪切、复制、粘贴和全选使用平台标准快捷键。

## 架构

```text
Tauri desktop shell
├── Vue 3 + Naive UI       应用外壳、设置、文件树、标签与反馈
├── CodeMirror 6           唯一 EditorState、选择区、历史与 transaction
│   └── Atomic Editor      所见即所得、表格、代码、图片与富内容 Widget
└── Rust core
    ├── Rope document      10–20MiB 文本、UTF-16/revision 增量同步
    ├── File services      分块读取、编码检测、原子保存与冲突检测
    └── Asset services     本地图片读取、写入与文件操作
```

关键边界：

- Vue 和 Pinia 只保存可序列化 UI/会话元数据，不保存第二份文档正文。
- Atomic Widget 使用框架无关 DOM，不为每个表格或代码块创建 Vue 子应用。
- 所有正文变更必须进入 CodeMirror transaction，再通过 UTF-16/revision 协议增量同步到 Rust Rope。
- `packages/atomic-editor` 是仓库内维护的编辑内核；需求无法由其公开能力满足时，直接修改内核源码。

更多细节见 [docs/architecture.md](docs/architecture.md) 与 [主题开发规范](docs/theme-authoring.md)。

## 从源码运行

### 环境要求

- Node.js 22
- 稳定版 Rust 工具链
- macOS：Xcode Command Line Tools
- Windows：Microsoft C++ Build Tools 与 WebView2

```bash
git clone https://github.com/Cout-GongXi/Zhpyr.git
cd Zhpyr
npm ci
npm run hooks:install
npm run tauri -- dev
```

构建当前平台安装包：

```bash
npm run tauri -- build
```

仅构建 macOS DMG：

```bash
npm run tauri -- build --bundles dmg
```

Tauri 安装包必须在对应操作系统的原生环境中构建。仓库的 `v*` 标签发布工作流会在 macOS 和 Windows Runner 上并行完成正式构建。

## 质量门禁

```bash
npm run typecheck
npm run test:run
npm run test:scroll
npm run benchmark:atomic
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run docs:check
```

性能回归覆盖 1MiB、10MiB 和 20MiB 混合 Markdown。功能测试统一位于 `tests/**/*.test.ts`。

## 参与贡献

欢迎提交 Issue 和 Pull Request。开始前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [AGENTS.md](AGENTS.md)。功能代码、功能配置或依赖变化必须同时新增或更新 `docs/changes/*.md`，并包含 Behavior、Impact、Verification 与 Compatibility 四个章节。

## 许可证

Zphyr 当前未附带开源许可证；除非仓库后续加入明确的 `LICENSE` 文件，否则保留所有权利。

Atomic Editor fork 的上游许可与归属记录见 [packages/atomic-editor/LICENSE](packages/atomic-editor/LICENSE) 和 [packages/atomic-editor/UPSTREAM.md](packages/atomic-editor/UPSTREAM.md)。本地参考目录 `milkup-main/` 不提交、不打包，也不构成 Zphyr 的代码来源。

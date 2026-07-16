# Zphyr

Zphyr 是一款面向 macOS 和 Windows 的桌面 Markdown 编辑器。项目使用 Tauri、Vue 3、CodeMirror 6 与 Rust Rope，以 Markdown 作为唯一可编辑内容源，在同一个编辑器状态中提供所见即所得和源码两种模式。

主要功能：

- 多标签编辑，每个标签独立保存正文、选择区、撤销历史、同步状态和冲突状态。
- 标题、强调、链接、列表、引用、代码块、表格、图片、KaTeX、Mermaid、HTML、脚注和大纲。
- 工作区文件树，以及新建、打开、保存、另存为、重命名、复制和删除文件。
- 中文输入法组合输入保护、UTF-16 增量同步、Rust Rope 分块载入和原子保存。
- dirty 草稿、标签顺序、工作区、文档位置和界面设置恢复。
- 针对大文档和异步内容设计的固定几何与滚动稳定机制。

Zphyr 不使用 Electron、ProseMirror 或 Milkdown 作为编辑内核。

## Installation

### 安装发行包

macOS 用户打开对应架构的 `.dmg` 文件，将 `zphyr.app` 拖入 `Applications`。当前测试包使用临时签名且尚未经过 Apple 公证；首次启动时可能需要右键应用并选择“打开”，或前往“系统设置 → 隐私与安全性”允许启动。

Windows 用户安装对应的 Tauri 安装包，并确保系统已启用 WebView2。

### 从源码运行

需要准备：

- Node.js 22
- 稳定版 Rust 工具链
- macOS：Xcode Command Line Tools
- Windows：Microsoft C++ Build Tools 与 WebView2

```bash
git clone git@github.com:Cout-GongXi/Zhpyr.git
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

## Usage

1. 启动 Zphyr 后，通过文件菜单或 `Ctrl/Cmd+O` 打开 Markdown 文件。
2. 使用左侧“文件”面板选择工作目录，使用“大纲”在当前文档标题之间跳转。
3. 代码块顶部左侧的语言输入框支持 `↑`、`↓`、`Enter` 和 `Esc`；复制图标位于右侧。Mermaid、公式、表格和 HTML 块使用稳定外框，超出空间的内容会自动缩放且不显示内部滚动条。
4. 使用顶部标签栏切换文档；右键已保存标签可执行与文件树一致的文件操作，关闭未保存标签时可选择保存、放弃或取消。
5. 通过右上角图标新建文档、切换侧栏、源码模式、主题或打开设置；设置中可以选择下次恢复上次文档或新建文档，并指定默认打开目录。
6. 使用 `Ctrl/Cmd+S` 保存，使用 `Ctrl/Cmd+Shift+S` 另存为。
7. 状态栏显示当前编辑模式和当前文档字符数。

常用快捷键：

| 功能 | 快捷键 |
| --- | --- |
| 新建文档 | `Ctrl/Cmd+N` |
| 打开文档 | `Ctrl/Cmd+O` |
| 保存 | `Ctrl/Cmd+S` |
| 另存为 | `Ctrl/Cmd+Shift+S` |
| 关闭标签 | `Ctrl/Cmd+W` |
| 撤销 | `Ctrl/Cmd+Z` |
| 重做 | `Ctrl/Cmd+Shift+Z` |
| 设置 | `Ctrl/Cmd+,` |

## Contributing

欢迎通过 Issue 和 Pull Request 参与项目。提交代码前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [AGENTS.md](AGENTS.md)。

基本流程：

1. 从 `main` 创建范围明确的分支；自动化分支使用 `codex/` 前缀。
2. 功能代码、功能配置或依赖发生变化时，同步新增或更新 `docs/changes/*.md`。
3. 将测试放在 `tests/**/*.test.ts`，不要削弱现有断言。
4. 提交前运行完整质量门禁：

```bash
npm run typecheck
npm run test:run
npm run test:scroll
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run docs:check
```

Pull Request 应说明修改动机、用户可见行为、兼容性和验证结果；界面修改请附截图，性能修改请附测量数据。

## License

Zphyr 当前尚未附带开源许可，除非仓库后续新增明确的 `LICENSE` 文件，否则保留所有权利。

本地参考项目 `milkup-main` 使用 MIT License；该许可仅适用于参考项目本身，不自动适用于 Zphyr。Zphyr 只借鉴其产品结构和交互思路，不复制其源码，也不提交或打包参考项目目录。 

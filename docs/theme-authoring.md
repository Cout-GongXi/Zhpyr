# Zphyr 主题开发规范

## 单一注册源

主题必须在 `src/theme.ts` 的 `ThemeDefinition` 注册表中定义。不要在 Vue 组件里写主题色，也不要按主题新增整份 CSS。注册表同时驱动文档 CSS Variables 与 Naive UI `GlobalThemeOverrides`，因此新增主题时必须提供完整的 `ThemeTokens`。

每个主题包含稳定且唯一的 `id`、设置页显示的 `label`、用途说明、`light` 或 `dark` 色彩模式，以及完整的背景、文字、边框、强调、状态、代码、语法色和 `ThemeTypography`。浅色主题加入 `LIGHT_THEME_IDS`，深色主题加入 `DARK_THEME_IDS`。主题 id 会写入会话数据，不应在没有 schema 迁移的情况下重命名或删除。

## Token 分层

背景层级按 `background/app → editor/sidebar → surface → raised → overlay → hover` 递进。文字保持 `text → textSecondary → muted → disabled` 四级。`accent` 用于主要操作和选中状态，`accentSoft` 用于低强度背景，`accentBorder` 用于聚焦边框。链接、危险、警告、成功、选区、当前行、搜索、拼写提示、光标、引用、表头和代码背景不得复用未经验证的任意色值。

浅色主题不得使用纯白背景配纯黑正文，深色主题不得使用纯黑背景或纯白正文。正文与编辑器背景至少达到 WCAG AA 4.5:1；颜色不能成为唯一的信息区分手段。普通 Markdown 页面最多使用三个主要强调色，危险、警告和成功等语义色不计入该限制。

编辑器 CSS 只消费语义变量，例如 `--editor-bg`、`--text-primary`、`--accent-color`。Atomic Widget 通过其主题 Facet 和这些变量消费同一主题，不维护另一份主题对象。产品可参考成熟编辑器的色彩层次，但不得复制第三方 CSS、字体或资源。

围栏代码的语法色同样来自 `ThemeTokens`。`syntaxKeyword`、`syntaxName`、`syntaxFunction`、`syntaxConstant`、`syntaxDefinition`、`syntaxType`、`syntaxOperator`、`syntaxComment` 和 `syntaxString` 会映射到 `--atomic-editor-hl-*` 变量，Atomic 再将 CodeMirror highlight tags 映射到这些变量。新增或调整主题时必须逐套检查代码高亮，不得在 Atomic CSS 中按主题写死另一份颜色。挂载到 `document.body` 的 Atomic 菜单也必须使用根级 `--atomic-editor-bg-*`、前景和边框变量，避免脱离主题继承边界。

## Naive UI 映射

`naiveThemeOverrides()` 必须覆盖 Common、Button、Input、Select、Switch、Slider、Tabs、Tree、Dropdown、Modal、Dialog 和 Tooltip。新增 Naive UI 组件时，先确认它能从 Common 正确继承；若出现独立颜色或层级，应在同一函数中补充组件 override，而不是在单个 Vue 文件中覆盖内部 class。

## 字体与尺寸

主题不捆绑或下载字体。`ThemeTypography` 为“系统默认”提供中英文正文、标题、界面和等宽回退栈，并定义正文行高、阅读宽度、段落/列表节奏、引用风格、H1–H6 字号及标题间距。用户选择的系统字体名称或导入字体通过 `--editor-font` 覆盖主题正文/标题字体；代码区继续使用主题的等宽安全栈。正文大小和缩放分别由 `--editor-body-size` 与 `--editor-zoom` 控制，主题不得写死这两个用户设置。

## 验收清单

1. 普通文字、弱化文字、链接、选区和键盘焦点对比度清晰。
2. 标题、引用、行内代码、代码块、表格、图片、数学与 Mermaid 层级一致。
3. 标签、树、下拉、输入、开关、滑块、弹窗和提示在对应明暗模式无突兀底色。
4. 切换主题不修改 Markdown、selection 或 undo history。
5. 主题切换后触发编辑器测量，长文档滚动位置不发生异常跳变。
6. 更新主题测试、变更说明和必要的截图，再运行完整质量门禁。

import type { GlobalThemeOverrides } from "naive-ui";

export const COLOR_MODES = ["light", "dark"] as const;
export type ColorMode = (typeof COLOR_MODES)[number];

export const LIGHT_THEME_IDS = ["paper", "github-light", "editorial"] as const;
export const DARK_THEME_IDS = ["github-dark", "catppuccin-macchiato", "midnight-ink"] as const;
export const THEME_IDS = [...LIGHT_THEME_IDS, ...DARK_THEME_IDS] as const;

export type LightThemeId = (typeof LIGHT_THEME_IDS)[number];
export type DarkThemeId = (typeof DARK_THEME_IDS)[number];
export type ThemeId = (typeof THEME_IDS)[number];

export interface ThemeTokens {
  background: string;
  editorBackground: string;
  sidebar: string;
  surface: string;
  raised: string;
  overlay: string;
  hover: string;
  text: string;
  textSecondary: string;
  muted: string;
  disabled: string;
  heading: string;
  border: string;
  borderStrong: string;
  controlBorder: string;
  accent: string;
  accentStrong: string;
  accentSoft: string;
  accentBorder: string;
  link: string;
  selection: string;
  currentLine: string;
  caret: string;
  search: string;
  searchActive: string;
  spellcheck: string;
  quoteBackground: string;
  codeBackground: string;
  codeText: string;
  tableHeader: string;
  tableStripe: string;
  danger: string;
  dangerBackground: string;
  warning: string;
  success: string;
  syntaxKeyword: string;
  syntaxName: string;
  syntaxFunction: string;
  syntaxConstant: string;
  syntaxDefinition: string;
  syntaxType: string;
  syntaxOperator: string;
  syntaxComment: string;
  syntaxString: string;
}

export interface ThemeTypography {
  bodyFont: string;
  headingFont: string;
  uiFont: string;
  monoFont: string;
  bodyLeading: string;
  measure: string;
  paragraphSpacing: string;
  listSpacing: string;
  quoteStyle: "paper" | "editorial" | "technical" | "decorative";
  quoteFontStyle: "normal" | "italic";
  headingWeight: string;
  heading1Size: string;
  heading2Size: string;
  heading3Size: string;
  heading4Size: string;
  heading5Size: string;
  heading6Size: string;
  heading1Before: string;
  heading2Before: string;
  heading3Before: string;
  headingDivider: string;
}

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  description: string;
  scheme: ColorMode;
  tokens: ThemeTokens;
  typography: ThemeTypography;
}

const systemSans = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
const humanistSans = 'Avenir Next, Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif';
const readingSerif = 'Charter, Literata, "Source Serif 4", "Noto Serif SC", "Source Han Serif SC", "Songti SC", STSong, serif';
const editorialSerif = 'Literata, Charter, "Source Serif 4", "Noto Serif SC", "Source Han Serif SC", "Songti SC", serif';
const systemMono = 'ui-monospace, "SFMono-Regular", "Cascadia Code", "JetBrains Mono", Consolas, monospace';

const technicalTypography: ThemeTypography = {
  bodyFont: systemSans, headingFont: systemSans, uiFont: systemSans, monoFont: systemMono,
  bodyLeading: "1.62", measure: "min(88ch, 92%)", paragraphSpacing: "0.72em",
  listSpacing: "0.28em", quoteStyle: "technical", quoteFontStyle: "normal", headingWeight: "700",
  heading1Size: "1.8em", heading2Size: "1.5em", heading3Size: "1.25em",
  heading4Size: "1.1em", heading5Size: "1em", heading6Size: "0.92em",
  heading1Before: "0.34em", heading2Before: "0.3em", heading3Before: "0.22em",
  headingDivider: "1px",
};

const paperTypography: ThemeTypography = {
  bodyFont: readingSerif, headingFont: readingSerif, uiFont: systemSans, monoFont: systemMono,
  bodyLeading: "1.78", measure: "min(72ch, 90%)", paragraphSpacing: "0.62em",
  listSpacing: "0.3em", quoteStyle: "paper", quoteFontStyle: "italic", headingWeight: "620",
  heading1Size: "1.72em", heading2Size: "1.44em", heading3Size: "1.24em",
  heading4Size: "1.12em", heading5Size: "1.02em", heading6Size: "0.94em",
  heading1Before: "0.42em", heading2Before: "0.34em", heading3Before: "0.26em",
  headingDivider: "0px",
};

const editorialTypography: ThemeTypography = {
  bodyFont: editorialSerif, headingFont: humanistSans, uiFont: systemSans, monoFont: systemMono,
  bodyLeading: "1.72", measure: "min(78ch, 91%)", paragraphSpacing: "0.9em",
  listSpacing: "0.34em", quoteStyle: "editorial", quoteFontStyle: "italic", headingWeight: "680",
  heading1Size: "1.92em", heading2Size: "1.54em", heading3Size: "1.18em",
  heading4Size: "1.08em", heading5Size: "1em", heading6Size: "0.9em",
  heading1Before: "0.46em", heading2Before: "0.38em", heading3Before: "0.28em",
  headingDivider: "0px",
};

const catppuccinTypography: ThemeTypography = {
  ...technicalTypography,
  bodyFont: humanistSans,
  headingFont: humanistSans,
  bodyLeading: "1.72",
  measure: "min(82ch, 91%)",
  paragraphSpacing: "0.78em",
  quoteStyle: "decorative", quoteFontStyle: "normal",
  headingWeight: "620",
  headingDivider: "0px",
};

const midnightTypography: ThemeTypography = {
  ...paperTypography,
  bodyLeading: "1.84",
  measure: "min(68ch, 89%)",
  paragraphSpacing: "0.5em",
  heading1Size: "1.62em",
  heading2Size: "1.4em",
  heading3Size: "1.2em",
  headingWeight: "600",
  headingDivider: "0px",
};

const paper: ThemeTokens = {
  background: "#eee9de", editorBackground: "#f6f1e7", sidebar: "#ebe5d8",
  surface: "#f2ede3", raised: "#faf6ed", overlay: "#fffaf1", hover: "#e5ddcf",
  text: "#3b352d", textSecondary: "#62594e", muted: "#7a7064", disabled: "#a69c8e",
  heading: "#2d3133", border: "#ddd4c5", borderStrong: "#c7bcaa", controlBorder: "#bdb19f",
  accent: "#2f6253", accentStrong: "#244c41", accentSoft: "#dce8df", accentBorder: "#86a798",
  link: "#315f86", selection: "#cbdccf", currentLine: "#ded7c94d", caret: "#7b3f34",
  search: "#e9cf8f99", searchActive: "#d1a94dcc", spellcheck: "#a84d42",
  quoteBackground: "#ece5d9", codeBackground: "#e9e4da", codeText: "#403a32",
  tableHeader: "#e8e1d5", tableStripe: "#f1ece280", danger: "#a54838",
  dangerBackground: "#f1deda", warning: "#89651e", success: "#397253",
  syntaxKeyword: "#754a82", syntaxName: "#864538", syntaxFunction: "#315f86",
  syntaxConstant: "#855d21", syntaxDefinition: "#397253", syntaxType: "#74562f",
  syntaxOperator: "#42677b", syntaxComment: "#7a7064", syntaxString: "#765333",
};

const githubLight: ThemeTokens = {
  background: "#f3f5f7", editorBackground: "#fdfefe", sidebar: "#f6f8fa",
  surface: "#f6f8fa", raised: "#ffffff", overlay: "#ffffff", hover: "#eaeef2",
  text: "#24292f", textSecondary: "#4f5964", muted: "#6e7781", disabled: "#9da6af",
  heading: "#1f2328", border: "#d8dee4", borderStrong: "#afb8c1", controlBorder: "#8c959f",
  accent: "#0969da", accentStrong: "#0550ae", accentSoft: "#ddf4ff", accentBorder: "#54aeff",
  link: "#0969da", selection: "#b6d7ff", currentLine: "#0969da0a", caret: "#0969da",
  search: "#fff8c5", searchActive: "#f2cc60", spellcheck: "#cf222e",
  quoteBackground: "transparent", codeBackground: "#eff1f3", codeText: "#24292f",
  tableHeader: "#f6f8fa", tableStripe: "#f6f8fa99", danger: "#cf222e",
  dangerBackground: "#ffebe9", warning: "#9a6700", success: "#1a7f37",
  syntaxKeyword: "#cf222e", syntaxName: "#953800", syntaxFunction: "#8250df",
  syntaxConstant: "#0550ae", syntaxDefinition: "#116329", syntaxType: "#953800",
  syntaxOperator: "#0550ae", syntaxComment: "#6e7781", syntaxString: "#0a3069",
};

const editorial: ThemeTokens = {
  background: "#edf1f5", editorBackground: "#f8fafc", sidebar: "#e9eef3",
  surface: "#f1f4f7", raised: "#fcfdfe", overlay: "#ffffff", hover: "#e3e9ef",
  text: "#343a40", textSecondary: "#55616d", muted: "#71808e", disabled: "#a1acb6",
  heading: "#202933", border: "#d9e0e7", borderStrong: "#bcc7d1", controlBorder: "#aebbc7",
  accent: "#245b78", accentStrong: "#18465f", accentSoft: "#dcebf2", accentBorder: "#78a1b5",
  link: "#286c8e", selection: "#c9dce8", currentLine: "#547f9914", caret: "#245b78",
  search: "#e8d9a3a6", searchActive: "#d2b75fd1", spellcheck: "#9c4d58",
  quoteBackground: "transparent", codeBackground: "#edf1f4", codeText: "#313b45",
  tableHeader: "#edf2f6", tableStripe: "#f1f5f880", danger: "#b04752",
  dangerBackground: "#f7e5e7", warning: "#8a6829", success: "#35715f",
  syntaxKeyword: "#70518d", syntaxName: "#8b4c54", syntaxFunction: "#266889",
  syntaxConstant: "#765b27", syntaxDefinition: "#35715f", syntaxType: "#5d5b8b",
  syntaxOperator: "#356f83", syntaxComment: "#71808e", syntaxString: "#5f6840",
};

const githubDark: ThemeTokens = {
  background: "#0f141a", editorBackground: "#0d1117", sidebar: "#161b22",
  surface: "#161b22", raised: "#1c2128", overlay: "#21262d", hover: "#292e36",
  text: "#c9d1d9", textSecondary: "#b1bac4", muted: "#8b949e", disabled: "#57606a",
  heading: "#e6edf3", border: "#30363d", borderStrong: "#484f58", controlBorder: "#59636e",
  accent: "#58a6ff", accentStrong: "#79c0ff", accentSoft: "#1f3b5a", accentBorder: "#388bfd",
  link: "#58a6ff", selection: "#264f78", currentLine: "#ffffff08", caret: "#79c0ff",
  search: "#6e5b1e99", searchActive: "#9e7f25cc", spellcheck: "#f85149",
  quoteBackground: "transparent", codeBackground: "#161b22", codeText: "#d2d9e0",
  tableHeader: "#1c2128", tableStripe: "#ffffff08", danger: "#ff7b72",
  dangerBackground: "#3d1f24", warning: "#d29922", success: "#3fb950",
  syntaxKeyword: "#ff7b72", syntaxName: "#ffa657", syntaxFunction: "#d2a8ff",
  syntaxConstant: "#79c0ff", syntaxDefinition: "#7ee787", syntaxType: "#ffa657",
  syntaxOperator: "#79c0ff", syntaxComment: "#8b949e", syntaxString: "#a5d6ff",
};

const catppuccin: ThemeTokens = {
  background: "#181926", editorBackground: "#24273a", sidebar: "#1e2030",
  surface: "#1e2030", raised: "#2a2d42", overlay: "#303348", hover: "#363a4f",
  text: "#cad3f5", textSecondary: "#b8c0e0", muted: "#a5adcb", disabled: "#6e738d",
  heading: "#e6e9ff", border: "#363a4f", borderStrong: "#494d64", controlBorder: "#5b6078",
  accent: "#8aadf4", accentStrong: "#b7bdf8", accentSoft: "#363a5f", accentBorder: "#7dc4e4",
  link: "#8aadf4", selection: "#494d64", currentLine: "#b7bdf80d", caret: "#f5bde6",
  search: "#eed49f4d", searchActive: "#eed49f99", spellcheck: "#ed8796",
  quoteBackground: "#292c41", codeBackground: "#1e2030", codeText: "#cad3f5",
  tableHeader: "#2a2d42", tableStripe: "#b7bdf808", danger: "#ed8796",
  dangerBackground: "#442f3b", warning: "#eed49f", success: "#a6da95",
  syntaxKeyword: "#c6a0f6", syntaxName: "#f5a97f", syntaxFunction: "#8aadf4",
  syntaxConstant: "#eed49f", syntaxDefinition: "#a6da95", syntaxType: "#f5bde6",
  syntaxOperator: "#91d7e3", syntaxComment: "#8087a2", syntaxString: "#a6da95",
};

const midnightInk: ThemeTokens = {
  background: "#101827", editorBackground: "#121d2d", sidebar: "#0d1725",
  surface: "#172335", raised: "#1b293d", overlay: "#213047", hover: "#26364c",
  text: "#d8d2c5", textSecondary: "#bbb5aa", muted: "#938f88", disabled: "#656b70",
  heading: "#eee5d5", border: "#29384c", borderStrong: "#3c4d63", controlBorder: "#536176",
  accent: "#c89b55", accentStrong: "#dfb56d", accentSoft: "#3a342d", accentBorder: "#8e734d",
  link: "#78b8b0", selection: "#334d5a", currentLine: "#d0aa650a", caret: "#d4aa68",
  search: "#8b682f66", searchActive: "#b9893d99", spellcheck: "#c57b72",
  quoteBackground: "#162234", codeBackground: "#172231", codeText: "#d1cdc4",
  tableHeader: "#1a293b", tableStripe: "#d8d2c508", danger: "#d58a80",
  dangerBackground: "#3d2b31", warning: "#d4aa68", success: "#77a58c",
  syntaxKeyword: "#b898c8", syntaxName: "#d19378", syntaxFunction: "#75a8c2",
  syntaxConstant: "#d4aa68", syntaxDefinition: "#77a58c", syntaxType: "#c0a574",
  syntaxOperator: "#75a8a3", syntaxComment: "#777d82", syntaxString: "#a9b77f",
};

export const THEMES: Record<ThemeId, ThemeDefinition> = {
  paper: { id: "paper", label: "Paper · 纸质阅读", description: "温暖纸张与文学长文", scheme: "light", tokens: paper, typography: paperTypography },
  "github-light": { id: "github-light", label: "GitHub Light", description: "清晰标准的技术文档", scheme: "light", tokens: githubLight, typography: technicalTypography },
  editorial: { id: "editorial", label: "Editorial · 编辑写作", description: "现代出版与正式写作", scheme: "light", tokens: editorial, typography: editorialTypography },
  "github-dark": { id: "github-dark", label: "GitHub Dark", description: "稳定高效的夜间技术写作", scheme: "dark", tokens: githubDark, typography: technicalTypography },
  "catppuccin-macchiato": { id: "catppuccin-macchiato", label: "Catppuccin Macchiato", description: "柔和舒适的创意笔记", scheme: "dark", tokens: catppuccin, typography: catppuccinTypography },
  "midnight-ink": { id: "midnight-ink", label: "Midnight Ink · 午夜墨水", description: "沉浸式文学阅读与写作", scheme: "dark", tokens: midnightInk, typography: midnightTypography },
};

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEME_IDS.includes(value as ThemeId);
}

export function isLightThemeId(value: unknown): value is LightThemeId {
  return typeof value === "string" && LIGHT_THEME_IDS.includes(value as LightThemeId);
}

export function isDarkThemeId(value: unknown): value is DarkThemeId {
  return typeof value === "string" && DARK_THEME_IDS.includes(value as DarkThemeId);
}

export function themeDefinition(themeId: ThemeId | "light" | "dark"): ThemeDefinition {
  if (themeId === "light") return THEMES.paper;
  if (themeId === "dark") return THEMES["github-dark"];
  return THEMES[themeId] ?? THEMES.paper;
}

const cssTokenMap: Record<keyof ThemeTokens, readonly string[]> = {
  background: ["--app-bg"], editorBackground: ["--editor-bg", "--atomic-editor-bg"],
  sidebar: ["--sidebar-bg"], surface: ["--surface-bg", "--atomic-editor-bg-panel"],
  raised: ["--surface-raised", "--widget-bg"], overlay: ["--overlay-bg"],
  hover: ["--surface-hover", "--atomic-editor-bg-surface"],
  text: ["--text-primary", "--atomic-editor-fg"], textSecondary: ["--text-secondary"],
  muted: ["--text-muted", "--control-text", "--marker-color", "--quote-text", "--atomic-editor-fg-muted"],
  disabled: ["--text-faint", "--text-disabled", "--atomic-editor-fg-faint"],
  heading: ["--heading-color"], border: ["--border-subtle", "--quote-border"],
  borderStrong: ["--widget-border", "--atomic-editor-border"], controlBorder: ["--control-border"],
  accent: ["--accent-color", "--atomic-editor-accent", "--atomic-editor-accent-bright"],
  accentStrong: ["--accent-strong", "--atomic-editor-link-hover"],
  accentSoft: ["--accent-soft", "--atomic-editor-accent-soft"], accentBorder: ["--accent-border"],
  link: ["--link-color", "--atomic-editor-link"], selection: ["--selection-bg", "--atomic-editor-selection-bg"],
  currentLine: ["--current-line-bg", "--atomic-editor-current-line-bg"], caret: ["--caret-color"],
  search: ["--search-bg", "--atomic-editor-search-bg"],
  searchActive: ["--search-active-bg", "--atomic-editor-search-bg-active"],
  spellcheck: ["--spellcheck-color", "--atomic-editor-spellcheck"],
  quoteBackground: ["--quote-bg", "--atomic-editor-quote-bg"],
  codeBackground: ["--code-bg", "--atomic-editor-code-bg"], codeText: ["--code-text"],
  tableHeader: ["--table-header-bg"], tableStripe: ["--table-stripe-bg"],
  danger: ["--danger-color", "--danger-border", "--atomic-editor-danger", "--atomic-editor-hl-invalid"],
  dangerBackground: ["--danger-bg", "--danger-soft", "--danger-highlight"],
  warning: ["--warning-color", "--atomic-editor-warning"], success: ["--success-color"],
  syntaxKeyword: ["--syntax-keyword", "--atomic-editor-hl-keyword"],
  syntaxName: ["--syntax-name", "--atomic-editor-hl-variable", "--atomic-editor-hl-property"],
  syntaxFunction: ["--syntax-function", "--atomic-editor-hl-function"],
  syntaxConstant: ["--syntax-constant", "--atomic-editor-hl-number"],
  syntaxDefinition: ["--syntax-definition", "--atomic-editor-hl-regexp", "--atomic-editor-hl-tag"],
  syntaxType: ["--syntax-type", "--atomic-editor-hl-type"],
  syntaxOperator: ["--syntax-operator", "--atomic-editor-hl-operator", "--atomic-editor-hl-escape"],
  syntaxComment: ["--syntax-comment", "--atomic-editor-hl-comment"],
  syntaxString: ["--syntax-string", "--atomic-editor-hl-string"],
};

const cssTypographyMap: Record<keyof ThemeTypography, string | null> = {
  bodyFont: "--theme-editor-font", headingFont: "--theme-heading-font", uiFont: "--ui-font",
  monoFont: "--editor-mono-font", bodyLeading: "--atomic-editor-body-leading",
  measure: "--atomic-editor-measure", paragraphSpacing: "--atomic-editor-paragraph-spacing",
  listSpacing: "--atomic-editor-list-spacing", quoteStyle: null,
  quoteFontStyle: "--atomic-editor-quote-font-style", headingWeight: "--heading-weight",
  heading1Size: "--heading-h1-size", heading2Size: "--heading-h2-size",
  heading3Size: "--heading-h3-size", heading4Size: "--heading-h4-size",
  heading5Size: "--heading-h5-size", heading6Size: "--heading-h6-size",
  heading1Before: "--heading-h1-before", heading2Before: "--heading-h2-before",
  heading3Before: "--heading-h3-before",
  headingDivider: "--heading-divider-width",
};

export function applyDocumentTheme(themeId: ThemeId): void {
  const definition = themeDefinition(themeId);
  const root = document.documentElement;
  root.dataset.theme = themeId;
  root.dataset.colorMode = definition.scheme;
  root.dataset.quoteStyle = definition.typography.quoteStyle;
  root.style.colorScheme = definition.scheme;
  for (const [token, properties] of Object.entries(cssTokenMap) as Array<[keyof ThemeTokens, readonly string[]]>) {
    for (const property of properties) root.style.setProperty(property, definition.tokens[token]);
  }
  for (const [token, property] of Object.entries(cssTypographyMap) as Array<[keyof ThemeTypography, string | null]>) {
    if (property) root.style.setProperty(property, definition.typography[token]);
  }
}

export function naiveThemeOverrides(themeId: ThemeId): GlobalThemeOverrides {
  const t = themeDefinition(themeId).tokens;
  return {
    common: {
      primaryColor: t.accent, primaryColorHover: t.accentStrong, primaryColorPressed: t.accentStrong,
      primaryColorSuppl: t.accent, bodyColor: t.background, cardColor: t.raised, modalColor: t.overlay,
      popoverColor: t.overlay, tableColor: t.surface, inputColor: t.surface, actionColor: t.surface,
      textColorBase: t.text, textColor1: t.text, textColor2: t.textSecondary, textColor3: t.muted,
      placeholderColor: t.disabled, textColorDisabled: t.disabled, borderColor: t.border,
      dividerColor: t.border, hoverColor: t.hover, closeColorHover: t.hover,
      closeColorPressed: t.accentSoft, errorColor: t.danger, warningColor: t.warning,
      successColor: t.success, borderRadius: "7px",
    },
    Button: { colorHover: t.hover, colorPressed: t.accentSoft, borderHover: `1px solid ${t.accentBorder}` },
    Input: { color: t.surface, colorFocus: t.surface, border: `1px solid ${t.controlBorder}` },
    InputNumber: { color: t.surface, border: `1px solid ${t.controlBorder}` },
    Select: { peers: { InternalSelection: { color: t.surface, border: `1px solid ${t.controlBorder}` } } },
    Switch: { railColorActive: t.accent, buttonColor: t.raised },
    Slider: { fillColor: t.accent, fillColorHover: t.accentStrong, handleColor: t.raised },
    Tabs: { tabColor: "transparent", tabColorSegment: t.surface, tabTextColorActiveLine: t.accent },
    Tree: { nodeColorHover: t.hover, nodeColorActive: t.accentSoft, nodeTextColor: t.text },
    Dropdown: { color: t.overlay, optionColorHover: t.hover, optionTextColor: t.text },
    Dialog: { color: t.overlay, titleTextColor: t.text, contentTextColor: t.textSecondary },
    Modal: { color: t.overlay }, Card: { color: t.raised, borderColor: t.border },
    Tooltip: { color: t.text, textColor: t.editorBackground },
  };
}

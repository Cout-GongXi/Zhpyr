import type { GlobalThemeOverrides } from "naive-ui";

export const COLOR_MODES = ["light", "dark"] as const;
export type ColorMode = (typeof COLOR_MODES)[number];

export const LIGHT_THEME_IDS = ["paper", "github-light", "newsprint"] as const;
export const DARK_THEME_IDS = ["graphite", "night", "ocean"] as const;
export const THEME_IDS = [...LIGHT_THEME_IDS, ...DARK_THEME_IDS] as const;

export type LightThemeId = (typeof LIGHT_THEME_IDS)[number];
export type DarkThemeId = (typeof DARK_THEME_IDS)[number];
export type ThemeId = (typeof THEME_IDS)[number];

export interface ThemeTokens {
  background: string;
  surface: string;
  raised: string;
  hover: string;
  text: string;
  textSecondary: string;
  muted: string;
  faint: string;
  heading: string;
  border: string;
  borderStrong: string;
  controlBorder: string;
  accent: string;
  accentStrong: string;
  accentSoft: string;
  accentBorder: string;
  selection: string;
  caret: string;
  codeBackground: string;
  codeText: string;
  tableHeader: string;
  danger: string;
  dangerBackground: string;
  warning: string;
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

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  scheme: ColorMode;
  tokens: ThemeTokens;
}

const paper: ThemeTokens = {
  background: "#f7f6f2", surface: "#faf9f6", raised: "#fffdfa", hover: "#efede7",
  text: "#292824", textSecondary: "#615e57", muted: "#77736a", faint: "#9a958b",
  heading: "#24231f", border: "#e8e5dd", borderStrong: "#d8d4ca", controlBorder: "#d5d0c5",
  accent: "#286794", accentStrong: "#4278ad", accentSoft: "#e7eef5", accentBorder: "#aebdca",
  selection: "#b8d3f5", caret: "#2a6fdb", codeBackground: "#f0ede6", codeText: "#373630",
  tableHeader: "#efede7", danger: "#a54838", dangerBackground: "#f8e9e5", warning: "#8c6b2f",
  syntaxKeyword: "#7b4f9d", syntaxName: "#8e4438", syntaxFunction: "#2f6594",
  syntaxConstant: "#8a5d20", syntaxDefinition: "#3e6f52", syntaxType: "#765b2d",
  syntaxOperator: "#3c6c88", syntaxComment: "#77736a", syntaxString: "#7a5732",
};

const githubLight: ThemeTokens = {
  ...paper,
  background: "#ffffff", surface: "#f6f8fa", raised: "#ffffff", hover: "#eaeef2",
  text: "#1f2328", textSecondary: "#59636e", muted: "#6e7781", faint: "#8c959f",
  heading: "#1f2328", border: "#d8dee4", borderStrong: "#afb8c1", controlBorder: "#afb8c1",
  accent: "#0969da", accentStrong: "#0550ae", accentSoft: "#ddf4ff", accentBorder: "#54aeff",
  selection: "#b6d7ff", caret: "#0969da", codeBackground: "#f6f8fa", codeText: "#24292f",
  tableHeader: "#f6f8fa", danger: "#cf222e", dangerBackground: "#ffebe9", warning: "#9a6700",
  syntaxKeyword: "#cf222e", syntaxName: "#953800", syntaxFunction: "#8250df",
  syntaxConstant: "#0550ae", syntaxDefinition: "#116329", syntaxType: "#953800",
  syntaxOperator: "#0550ae", syntaxComment: "#6e7781", syntaxString: "#0a3069",
};

const newsprint: ThemeTokens = {
  ...paper,
  background: "#f3f0e7", surface: "#f7f4eb", raised: "#fffdf6", hover: "#e8e2d5",
  text: "#2c211c", textSecondary: "#65564d", muted: "#7b6d63", faint: "#9c8e82",
  heading: "#241713", border: "#ddd4c6", borderStrong: "#c5b8a7", controlBorder: "#c9bdad",
  accent: "#7b3f2f", accentStrong: "#5f2d22", accentSoft: "#efe0d8", accentBorder: "#bd8d79",
  selection: "#d8c1a8", caret: "#7b3f2f", codeBackground: "#e8e1d5", codeText: "#352a24",
  tableHeader: "#e9e2d6", danger: "#9d352e", dangerBackground: "#f3dfda", warning: "#866528",
  syntaxKeyword: "#824f8c", syntaxName: "#994c37", syntaxFunction: "#365e84",
  syntaxConstant: "#85602b", syntaxDefinition: "#49694d", syntaxType: "#775b35",
  syntaxOperator: "#42677b", syntaxComment: "#83766c", syntaxString: "#765538",
};

const graphite: ThemeTokens = {
  background: "#1f2123", surface: "#25272a", raised: "#2a2d30", hover: "#303337",
  text: "#e8e6e1", textSecondary: "#c5c1ba", muted: "#a39f97", faint: "#7e7b75",
  heading: "#f3f1ec", border: "#36393d", borderStrong: "#484c51", controlBorder: "#50545a",
  accent: "#79add8", accentStrong: "#6599c4", accentSoft: "#293d4e", accentBorder: "#58758c",
  selection: "#355b78", caret: "#7db7e8", codeBackground: "#302a29", codeText: "#dedbd5",
  tableHeader: "#32353a", danger: "#e49383", dangerBackground: "#3d2a27", warning: "#d6ae65",
  syntaxKeyword: "#c7a0e3", syntaxName: "#e69b8e", syntaxFunction: "#8fc2eb",
  syntaxConstant: "#e1bb75", syntaxDefinition: "#8fc5a0", syntaxType: "#d7bd83",
  syntaxOperator: "#8dc4dc", syntaxComment: "#99968f", syntaxString: "#d7ae7e",
};

const night: ThemeTokens = {
  ...graphite,
  background: "#363b40", surface: "#2e3033", raised: "#3e4348", hover: "#474d54",
  text: "#d7dde3", textSecondary: "#b8bfc6", muted: "#9da6ae", faint: "#78828b",
  heading: "#ffffff", border: "#4a5056", borderStrong: "#596169", controlBorder: "#616a73",
  accent: "#6dc1e7", accentStrong: "#4aa5d0", accentSoft: "#344d5b", accentBorder: "#5688a0",
  selection: "#4a89dc", caret: "#8fd6f5", codeBackground: "#2f3337", codeText: "#e4e8ec",
  tableHeader: "#474d54", danger: "#f28b82", dangerBackground: "#533432", warning: "#e0b75d",
};

const ocean: ThemeTokens = {
  ...graphite,
  background: "#10212b", surface: "#152a36", raised: "#193442", hover: "#214252",
  text: "#d8e8ed", textSecondary: "#b3cbd2", muted: "#89a8b2", faint: "#668792",
  heading: "#eef9fb", border: "#284957", borderStrong: "#376172", controlBorder: "#426c7c",
  accent: "#5cc8d7", accentStrong: "#3baaba", accentSoft: "#183f49", accentBorder: "#3d7e89",
  selection: "#245b6b", caret: "#72d7e4", codeBackground: "#0d1b23", codeText: "#d5e7ec",
  tableHeader: "#193744", danger: "#f08f86", dangerBackground: "#4a2b2d", warning: "#dfbd6b",
  syntaxKeyword: "#d6a5ed", syntaxName: "#f29c91", syntaxFunction: "#79c7f2",
  syntaxConstant: "#e8c47c", syntaxDefinition: "#82d4ac", syntaxType: "#e0c58d",
  syntaxOperator: "#75d1dc", syntaxComment: "#7899a3", syntaxString: "#b8d990",
};

export const THEMES: Record<ThemeId, ThemeDefinition> = {
  paper: { id: "paper", label: "纸白", scheme: "light", tokens: paper },
  "github-light": { id: "github-light", label: "GitHub 清爽", scheme: "light", tokens: githubLight },
  newsprint: { id: "newsprint", label: "新闻纸", scheme: "light", tokens: newsprint },
  graphite: { id: "graphite", label: "石墨", scheme: "dark", tokens: graphite },
  night: { id: "night", label: "夜幕", scheme: "dark", tokens: night },
  ocean: { id: "ocean", label: "深海", scheme: "dark", tokens: ocean },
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
  if (themeId === "dark") return THEMES.night;
  return THEMES[themeId] ?? THEMES.paper;
}

const cssTokenMap: Record<keyof ThemeTokens, readonly string[]> = {
  background: ["--editor-bg", "--atomic-editor-bg"],
  surface: ["--surface-bg", "--atomic-editor-bg-panel"],
  raised: ["--surface-raised", "--widget-bg"],
  hover: ["--surface-hover", "--atomic-editor-bg-surface"],
  text: ["--text-primary", "--atomic-editor-fg"],
  textSecondary: ["--text-secondary"],
  muted: ["--text-muted", "--control-text", "--marker-color", "--quote-text", "--atomic-editor-fg-muted"],
  faint: ["--text-faint", "--atomic-editor-fg-faint"],
  heading: ["--heading-color"], border: ["--border-subtle", "--quote-border"],
  borderStrong: ["--widget-border", "--atomic-editor-border"], controlBorder: ["--control-border"],
  accent: ["--accent-color", "--atomic-editor-accent", "--atomic-editor-accent-bright", "--atomic-editor-link"],
  accentStrong: ["--accent-strong", "--atomic-editor-link-hover"],
  accentSoft: ["--accent-soft", "--atomic-editor-accent-soft"], accentBorder: ["--accent-border"],
  selection: ["--selection-bg", "--atomic-editor-selection-bg"], caret: ["--caret-color"],
  codeBackground: ["--code-bg", "--atomic-editor-code-bg"],
  codeText: ["--code-text"], tableHeader: ["--table-header-bg"],
  danger: ["--danger-color", "--danger-border", "--atomic-editor-danger", "--atomic-editor-hl-invalid"],
  dangerBackground: ["--danger-bg", "--danger-soft", "--danger-highlight"],
  warning: ["--warning-color", "--atomic-editor-warning"],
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

export function applyDocumentTheme(themeId: ThemeId): void {
  const definition = themeDefinition(themeId);
  document.documentElement.dataset.theme = themeId;
  document.documentElement.dataset.colorMode = definition.scheme;
  document.documentElement.style.colorScheme = definition.scheme;
  for (const [token, properties] of Object.entries(cssTokenMap) as Array<[keyof ThemeTokens, readonly string[]]>) {
    for (const property of properties) document.documentElement.style.setProperty(property, definition.tokens[token]);
  }
}

export function naiveThemeOverrides(themeId: ThemeId): GlobalThemeOverrides {
  const t = themeDefinition(themeId).tokens;
  return {
    common: {
      primaryColor: t.accent,
      primaryColorHover: t.accentStrong,
      primaryColorPressed: t.accentStrong,
      primaryColorSuppl: t.accent,
      bodyColor: t.background,
      cardColor: t.raised,
      modalColor: t.raised,
      popoverColor: t.raised,
      tableColor: t.surface,
      inputColor: t.surface,
      actionColor: t.surface,
      textColorBase: t.text,
      textColor1: t.text,
      textColor2: t.textSecondary,
      textColor3: t.muted,
      borderColor: t.border,
      dividerColor: t.border,
      hoverColor: t.hover,
      closeColorHover: t.hover,
      closeColorPressed: t.accentSoft,
      errorColor: t.danger,
      warningColor: t.warning,
      borderRadius: "7px",
    },
    Button: { colorHover: t.hover, colorPressed: t.accentSoft, borderHover: `1px solid ${t.accentBorder}` },
    Input: { color: t.surface, colorFocus: t.surface, border: `1px solid ${t.controlBorder}` },
    Select: { peers: { InternalSelection: { color: t.surface, border: `1px solid ${t.controlBorder}` } } },
    Switch: { railColorActive: t.accent, buttonColor: t.raised },
    Slider: { fillColor: t.accent, fillColorHover: t.accentStrong, handleColor: t.raised },
    Tabs: { tabColor: "transparent", tabColorSegment: t.surface, tabTextColorActiveLine: t.accent },
    Tree: { nodeColorHover: t.hover, nodeColorActive: t.accentSoft, nodeTextColor: t.text },
    Dropdown: { color: t.raised, optionColorHover: t.hover, optionTextColor: t.text },
    Dialog: { color: t.raised, titleTextColor: t.text, contentTextColor: t.textSecondary },
    Modal: { color: t.raised },
    Tooltip: { color: t.text, textColor: t.background },
  };
}

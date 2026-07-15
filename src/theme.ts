export const THEME_IDS = ["light", "dark"] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEME_IDS.includes(value as ThemeId);
}

export function applyDocumentTheme(themeId: ThemeId): void {
  document.documentElement.dataset.theme = themeId;
  document.documentElement.style.colorScheme = themeId;
}

/**
 * Migration boundary for preview implementations.
 *
 * The legacy Typora-mode renderer remains the sole preview provider until an
 * Atomic module has passed its own migration phase.  Keeping this serializable
 * configuration separate from EditorState prevents UI/session state from ever
 * retaining document text, syntax trees, or decorations.
 */
export const previewFeatureNames = [
  "inline",
  "heading",
  "list",
  "code",
  "table",
  "image",
  "math",
  "mermaid",
  "html",
  "footnote",
] as const;

export type PreviewFeature = (typeof previewFeatureNames)[number];

export type PreviewFeatureFlags = Readonly<Record<PreviewFeature, boolean>>;

/** All Atomic modules are deliberately opt-in during the staged migration. */
export const defaultPreviewFeatureFlags: PreviewFeatureFlags = Object.freeze({
  inline: false,
  heading: false,
  list: false,
  code: false,
  table: false,
  image: false,
  math: false,
  mermaid: false,
  html: false,
  footnote: false,
});

export function enabledPreviewFeatures(
  flags: PreviewFeatureFlags = defaultPreviewFeatureFlags,
): ReadonlySet<PreviewFeature> {
  return new Set(previewFeatureNames.filter((feature) => flags[feature]));
}

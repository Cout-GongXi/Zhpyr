import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import { indentOnInput } from "@codemirror/language";
import { type Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap, lineNumbers, highlightActiveLineGutter } from "@codemirror/view";
import { atomicMarkdownSyntax } from "./atomic-theme";
import { autoCloseCodeFence, extendEmphasisPair, startAsteriskList } from "./edit-helpers";
import { highlightMarkdown } from "./highlight";
import { imageBlocks } from "./image-blocks";
import { imageAssetEditing } from "./image-assets";
import { markdownClipboard } from "./markdown-clipboard";
import { inlinePreview } from "./inline-preview";
import { tables } from "./table-widget";
import { atomicCompositionGuard } from "./composition";
import { atomicDocumentIndexField } from "./document-index";
import { footnotePreview } from "./footnotes";
import { mathMarkdownExtension } from "./math-markdown";
import { richPreview } from "./rich-preview";
import { CODE_LANGUAGE_DESCRIPTIONS, codeBlockEditing } from "./code-block";
import {
  atomicPlatformServicesFacet,
  defaultAtomicPlatformServices,
  type AtomicPlatformServices,
} from "./platform";
export {
  atomicColorSchemeFacet,
  atomicDocumentContextFacet,
  atomicPlatformServicesFacet,
  atomicTransactionOrigin,
  type AtomicDocumentContext,
  type AtomicAssetMutation,
  type AtomicColorScheme,
  type AtomicPlatformServices,
  type AtomicTransactionOrigin,
} from "./platform";

export type AtomicEditorMode = "wysiwyg" | "source";

export interface AtomicEditorConfig {
  mode: AtomicEditorMode;
  platform?: Partial<AtomicPlatformServices>;
}

const sourceTheme = EditorView.theme({
  "&.cm-atomic-source .cm-scroller": {
    fontFamily: 'var(--atomic-editor-font, ui-monospace, "SFMono-Regular", "Cascadia Code", Consolas, monospace)',
    fontSize: "var(--atomic-editor-body-size, 1rem)",
    overflowX: "hidden",
  },
  "&.cm-atomic-source .cm-content": { maxWidth: "none", width: "calc(100% - clamp(24px, 8vw, 160px))", minWidth: "0", margin: "0 auto" },
  "&.cm-atomic-source .cm-line": { whiteSpace: "pre-wrap", overflowWrap: "anywhere", wordBreak: "break-word" },
  "&.cm-atomic-source .cm-gutters": { display: "flex" },
});

export function atomicEditorModeExtension(mode: AtomicEditorMode, platform: AtomicPlatformServices): Extension {
  if (mode === "source") {
    return [
      EditorView.editorAttributes.of({ class: "cm-atomic-source" }),
      drawSelection(),
      lineNumbers(),
      highlightActiveLineGutter(),
      sourceTheme,
    ];
  }
  return [
    EditorView.editorAttributes.of({ class: "cm-atomic-live-preview" }),
    tables({ onLinkClick: platform.openExternal }),
    imageBlocks(),
    footnotePreview(),
    richPreview(platform),
    codeBlockEditing(),
    inlinePreview({ onLinkClick: platform.openExternal }),
  ];
}

export function atomicEditorExtensions({ mode, platform: overrides = {} }: AtomicEditorConfig): Extension {
  const platform: AtomicPlatformServices = { ...defaultAtomicPlatformServices, ...overrides };
  return [
    // Platform services must be available before state fields create their
    // initial widgets. HTML/image fields resolve local assets during create.
    atomicPlatformServicesFacet.of(platform),
    indentOnInput(),
    closeBrackets(),
    startAsteriskList,
    extendEmphasisPair,
    autoCloseCodeFence,
    atomicCompositionGuard(),
    imageAssetEditing(),
    markdownClipboard(),
    atomicDocumentIndexField,
    markdown({
      base: markdownLanguage,
      codeLanguages: CODE_LANGUAGE_DESCRIPTIONS,
      extensions: [highlightMarkdown, mathMarkdownExtension],
    }),
    markdownLanguage.data.of({ closeBrackets: { brackets: ["(", "[", "{", "'", '"', "*", "_", "`"] } }),
    atomicMarkdownSyntax,
    keymap.of([
      ...closeBracketsKeymap,
      ...historyKeymap,
      ...markdownKeymap,
      indentWithTab,
      ...defaultKeymap,
    ]),
    atomicEditorModeExtension(mode, platform),
  ];
}

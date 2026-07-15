import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { mathMarkdownExtension } from "./math-markdown";
import {
  htmlImageMarkdownExtension,
  imageMarkdownExtension,
} from "./image-markdown";
import { codeLanguageDescriptions } from "./code-languages";

/**
 * The single Markdown language profile used by editing, syntax decorations and
 * future background features. Keeping this centralized prevents parser drift.
 */
export const markdownProfile = markdown({
  base: markdownLanguage,
  codeLanguages: codeLanguageDescriptions,
  extensions: [
    GFM,
    mathMarkdownExtension,
    imageMarkdownExtension,
    htmlImageMarkdownExtension,
  ],
});

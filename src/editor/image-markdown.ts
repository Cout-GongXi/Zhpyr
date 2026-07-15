import type { InlineContext, MarkdownConfig } from "@lezer/markdown";

const OPEN_BRACE = 123;
const OPEN_ANGLE = 60;

export interface ParsedHtmlImage {
  source: string;
  alt: string;
  zoom: number;
  sourceFrom: number;
  sourceTo: number;
}

const ATTRIBUTE = /([A-Za-z_:][-A-Za-z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gy;

export function parseSafeHtmlImage(source: string): ParsedHtmlImage | null {
  const open = /^<img\b/i.exec(source);
  const close = /\/?>$/.exec(source);
  if (!open || !close) return null;
  const bodyTo = close.index;
  let position = open[0].length;
  const attributes = new Map<string, { value: string; from: number; to: number }>();

  while (position < bodyTo) {
    while (/\s/.test(source[position] ?? "")) position += 1;
    if (position >= bodyTo) break;
    ATTRIBUTE.lastIndex = position;
    const match = ATTRIBUTE.exec(source);
    if (!match || match.index !== position) return null;
    const name = match[1].toLowerCase();
    if (!match[2] && !match[3] && !match[4]) return null;
    if (!new Set(["src", "alt", "style"]).has(name) || attributes.has(name)) return null;
    const value = match[2] ?? match[3] ?? match[4];
    const valueOffset = match[0].indexOf(value);
    attributes.set(name, {
      value,
      from: match.index + valueOffset,
      to: match.index + valueOffset + value.length,
    });
    position = ATTRIBUTE.lastIndex;
  }

  const src = attributes.get("src");
  if (!src || /^(?:javascript|vbscript):/i.test(src.value.trim())) return null;
  if (/^data:/i.test(src.value) && !/^data:image\/(?:png|jpeg|gif|webp|avif|bmp);/i.test(src.value)) {
    return null;
  }
  const style = attributes.get("style")?.value ?? "zoom:100%;";
  const zoomMatch = /^\s*zoom\s*:\s*(\d+(?:\.\d+)?)%\s*;?\s*$/i.exec(style);
  if (!zoomMatch) return null;
  const zoom = Number(zoomMatch[1]);
  if (!Number.isFinite(zoom) || zoom <= 0 || zoom > 400) return null;
  return {
    source: src.value,
    alt: attributes.get("alt")?.value ?? "",
    zoom,
    sourceFrom: src.from,
    sourceTo: src.to,
  };
}

function htmlImageEnd(context: InlineContext, position: number): number {
  let quote = 0;
  for (let cursor = position; cursor < context.end; cursor += 1) {
    const character = context.char(cursor);
    if (quote) {
      if (character === quote) quote = 0;
    } else if (character === 34 || character === 39) {
      quote = character;
    } else if (character === 62) {
      return cursor + 1;
    }
  }
  return -1;
}

export const htmlImageMarkdownExtension: MarkdownConfig = {
  defineNodes: ["HtmlImage"],
  parseInline: [
    {
      name: "HtmlImage",
      before: "HTMLTag",
      parse(context, next, position) {
        if (next !== OPEN_ANGLE) return -1;
        const end = htmlImageEnd(context, position);
        if (end < 0 || !parseSafeHtmlImage(context.slice(position, end))) return -1;
        return context.addElement(context.elt("HtmlImage", position, end));
      },
    },
  ],
};

/** Parses the project image sizing suffix as a real Lezer node. */
export const imageMarkdownExtension: MarkdownConfig = {
  defineNodes: ["ImageAttributes", "ImageWidthMark", "ImageWidthValue"],
  parseInline: [
    {
      name: "ImageAttributes",
      after: "Image",
      parse(context, next, position) {
        if (next !== OPEN_BRACE) return -1;
        const rest = context.slice(position, context.end);
        const match = /^\{[ \t]*width[ \t]*=[ \t]*(\d+(?:\.\d+)?)(%|px)[ \t]*\}/.exec(
          rest,
        );
        if (!match) return -1;

        const valueText = `${match[1]}${match[2]}`;
        const valueFrom = position + match[0].indexOf(valueText);
        const to = position + match[0].length;
        return context.addElement(
          context.elt("ImageAttributes", position, to, [
            context.elt("ImageWidthMark", position, valueFrom),
            context.elt("ImageWidthValue", valueFrom, valueFrom + valueText.length),
            context.elt("ImageWidthMark", to - 1, to),
          ]),
        );
      },
    },
  ],
};

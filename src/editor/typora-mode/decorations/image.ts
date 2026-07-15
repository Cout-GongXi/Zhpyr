import { Decoration, type EditorView } from "@codemirror/view";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import { editorThemeIdFacet } from "../../theme";
import { parseSafeHtmlImage } from "../../image-markdown";
import type { SourceRange } from "../active-range";
import { rangeIsActive } from "../active-range";
import {
  documentContextFacet,
  ImageWidget,
  editorWidthBucket,
  resolveImageSource,
} from "../widgets/image";
import { widgetGeometryRegistryFacet } from "../widgets/height-cache";
import {
  pushReplaceDecoration,
  pushReplacementRange,
  type TyporaDecorationRanges,
} from "./shared";

export function collectImageDecorations(
  node: SyntaxNodeRef,
  view: EditorView,
  activeRanges: readonly SourceRange[],
  decorations: TyporaDecorationRanges,
): void {
  if (node.name !== "Image" && node.name !== "HtmlImage") return;
  const parts = imageParts(node.node, view);
  if (!parts) return;
  const context = view.state.facet(documentContextFacet);
  const resolved = resolveImageSource(parts.destination, context);
  const block = isBlockImage(view, node.from, parts.fullTo);
  const actions = {
    documentId: context.documentId,
    source: parts.destination,
    imageFrom: node.from,
    imageTo: node.to,
    urlFrom: parts.urlFrom,
    urlTo: parts.urlTo,
    attributeFrom: parts.attributeFrom,
    attributeTo: parts.attributeTo,
    width: parts.width,
    alt: parts.alt,
    representation: parts.representation,
    zoom: parts.zoom,
    local: resolved.kind === "local",
  };
  if (rangeIsActive(node.from, parts.fullTo, activeRanges)) {
    pushReplacementRange(decorations, "image", node.from, parts.fullTo);
    const widget = new ImageWidget(
      resolved,
      parts.alt,
      parts.title,
      actions,
      true,
      parts.width,
      parts.representation,
      parts.zoom,
      view.state.facet(editorThemeIdFacet),
      editorWidthBucket(view),
      view.state.facet(widgetGeometryRegistryFacet),
    );
    widget.primeIntrinsicSize(view);
    decorations.display.push(
      Decoration.mark({ class: "cm-md-image-source" }).range(node.from, parts.fullTo),
      Decoration.widget({
        block,
        side: 1,
        widget,
      }).range(parts.fullTo),
    );
    return;
  }

  const widget = new ImageWidget(
    resolved,
    parts.alt,
    parts.title,
    actions,
    false,
    parts.width,
    parts.representation,
    parts.zoom,
    view.state.facet(editorThemeIdFacet),
    editorWidthBucket(view),
    view.state.facet(widgetGeometryRegistryFacet),
  );
  widget.primeIntrinsicSize(view);
  pushReplaceDecoration(
    decorations,
    "image",
    node.from,
    parts.fullTo,
    {
      block,
      inclusive: false,
      widget,
    },
  );
}

interface ImageParts {
  alt: string;
  destination: string;
  title: string;
  urlFrom: number;
  urlTo: number;
  attributeFrom: number | null;
  attributeTo: number | null;
  width: string | null;
  representation: "markdown" | "html";
  zoom: number;
  fullTo: number;
}

function imageParts(node: SyntaxNode, view: EditorView): ImageParts | null {
  if (node.name === "HtmlImage") {
    const parsed = parseSafeHtmlImage(view.state.doc.sliceString(node.from, node.to));
    if (!parsed) return null;
    return {
      alt: parsed.alt,
      destination: parsed.source,
      title: "",
      urlFrom: node.from + parsed.sourceFrom,
      urlTo: node.from + parsed.sourceTo,
      attributeFrom: null,
      attributeTo: null,
      width: null,
      representation: "html",
      zoom: parsed.zoom,
      fullTo: node.to,
    };
  }
  let altEnd: number | null = null;
  let url: SyntaxNode | null = null;
  let title: SyntaxNode | null = null;
  const cursor = node.cursor();

  if (cursor.firstChild()) {
    do {
      if (cursor.name === "URL") url = cursor.node;
      else if (cursor.name === "LinkTitle") title = cursor.node;
      else if (
        cursor.name === "LinkMark" &&
        view.state.doc.sliceString(cursor.from, cursor.to) === "]"
      ) {
        altEnd = cursor.from;
      }
    } while (cursor.nextSibling());
  }

  if (!url || altEnd === null) return null;
  const attributes = imageAttributes(node, view);
  return {
    alt: view.state.doc.sliceString(node.from + 2, altEnd),
    destination: view.state.doc.sliceString(url.from, url.to),
    title: title
      ? stripTitleQuotes(view.state.doc.sliceString(title.from, title.to))
      : "",
    urlFrom: url.from,
    urlTo: url.to,
    attributeFrom: attributes?.from ?? null,
    attributeTo: attributes?.to ?? null,
    width: attributes?.width ?? null,
    representation: "markdown",
    zoom: percentageWidth(attributes?.width),
    fullTo: attributes?.to ?? node.to,
  };
}

function percentageWidth(width: string | undefined): number {
  const match = /^(\d+(?:\.\d+)?)%$/.exec(width ?? "");
  return match ? Number(match[1]) : 100;
}

function imageAttributes(
  node: SyntaxNode,
  view: EditorView,
): { from: number; to: number; width: string } | null {
  const attributes = node.nextSibling;
  if (!attributes || attributes.name !== "ImageAttributes" || attributes.from !== node.to) {
    return null;
  }
  const width = attributes.getChild("ImageWidthValue");
  if (!width) return null;
  return {
    from: attributes.from,
    to: attributes.to,
    width: view.state.doc.sliceString(width.from, width.to),
  };
}

function isBlockImage(view: EditorView, from: number, to: number): boolean {
  const line = view.state.doc.lineAt(from);
  return line.to === to && line.text.trim() === view.state.doc.sliceString(from, to);
}

function stripTitleQuotes(title: string): string {
  if (title.length < 2) return title;
  const first = title[0];
  const last = title[title.length - 1];
  return (first === '"' && last === '"') ||
    (first === "'" && last === "'") ||
    (first === "(" && last === ")")
    ? title.slice(1, -1)
    : title;
}

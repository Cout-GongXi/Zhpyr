import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Transaction,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from '@codemirror/view';
import { treeGrowthEffect, treeProgressPlugin } from './tree-progress';
import {
  atomicDocumentContextFacet,
  atomicPlatformServicesFacet,
  atomicTransactionOrigin,
  type AtomicDocumentContext,
  type AtomicPlatformServices,
} from './platform';
import { replaceImageWithAsset } from './image-assets';

// Image blocks.
//
// When a markdown image (`![alt](url)`) appears in the doc, we render
// the actual image as a block-level widget immediately below the line
// that contains its source. This follows Obsidian's model: the
// markdown text and the rendered image coexist, with the markdown
// visible only when its line is active (cursor on the line).
//
// Block widgets can't come from a ViewPlugin (CM6 requires them to
// originate from a StateField or a mandatory facet), so this lives
// in its own StateField alongside the ViewPlugin-based inline
// decorations. The two compose naturally — CM6 layers their
// decoration sets at render time.
//
// Scope: we emit one image widget per Image node. Images inside
// otherwise-text paragraphs still get a widget below the paragraph;
// it's visually slightly awkward but matches the "always render
// the image" invariant. Most markdown in practice has images on
// their own line, where this looks right.

// Session-lifetime cache of observed natural image dimensions, keyed
// by URL. CM6's virtualizer unmounts line DOM when it leaves the
// viewport and calls `toDOM` again on the way back. Without a
// cache, the `<img>` starts with no intrinsic size on each remount,
// lays out as a zero-height box, measures, then snaps to its real
// size once decode completes — and the heightmap grows under the
// scroll animation. On iOS that reads as an anchor conflict and
// halts kinetic scroll, but only in the direction where the growth
// opposes the scroll (e.g. scrolling up past a remounting image
// that just grew taller pushes content down against the motion).
// Setting `width` and `height` attrs from this cache pins the
// aspect ratio on mount, so there's no grow-after-mount event.
const dimensionCache = new Map<string, { w: number; h: number }>();

function applyIntrinsicScale(
  img: HTMLImageElement,
  width: number,
  height: number,
  scale: number,
): void {
  const factor = Math.max(0.01, scale / 100);
  img.width = Math.max(1, Math.round(width * factor));
  img.height = Math.max(1, Math.round(height * factor));
  // `zoom` is kept only as a pre-decode fallback. Once intrinsic dimensions
  // are known, explicit dimensions work consistently in Chromium and WKWebView.
  img.style.zoom = '1';
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly resolvedSrc: string,
    readonly alt: string,
    readonly scale: number,
    readonly load: (() => Promise<{ url: string; width?: number; height?: number }>) | null,
    readonly context: AtomicDocumentContext,
    readonly platform: AtomicPlatformServices,
  ) {
    super();
  }

  eq(other: ImageWidget): boolean {
    return other.src === this.src &&
      other.resolvedSrc === this.resolvedSrc &&
      other.alt === this.alt &&
      other.scale === this.scale;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-atomic-image';
    const img = document.createElement('img');
    img.alt = this.alt;
    img.loading = 'lazy';
    // Preserve the requested size before async metadata arrives. Local images
    // replace this non-standard fallback with scaled intrinsic dimensions.
    img.style.zoom = String(this.scale / 100);
    // Set intrinsic dims from the cache so the widget reserves the
    // right box before the image decodes — prevents the remount +
    // resize cycle that halts iOS momentum scroll. On first-ever
    // mount the cache is cold; the `load` listener below records
    // the natural dims so subsequent remounts come up pre-sized.
    // CSS (`max-width: 100%; height: auto` on the img) still lets
    // the browser scale the attributes to the content column.
    const cacheKey = this.resolvedSrc || this.src;
    const cached = dimensionCache.get(cacheKey);
    if (cached) {
      applyIntrinsicScale(img, cached.w, cached.h, this.scale);
    } else {
      img.addEventListener('load', () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          dimensionCache.set(cacheKey, {
            w: img.naturalWidth,
            h: img.naturalHeight,
          });
          applyIntrinsicScale(img, img.naturalWidth, img.naturalHeight, this.scale);
          view.requestMeasure();
        }
      });
    }
    wrap.appendChild(img);
    if (this.resolvedSrc) {
      img.src = this.resolvedSrc;
    } else if (this.load) {
      wrap.classList.add('cm-atomic-image-loading');
      void this.load()
        .then((loaded) => {
          if (!wrap.isConnected) return;
          if (loaded.width && loaded.height) {
            dimensionCache.set(cacheKey, { w: loaded.width, h: loaded.height });
            applyIntrinsicScale(img, loaded.width, loaded.height, this.scale);
          }
          img.src = loaded.url;
          wrap.classList.remove('cm-atomic-image-loading');
          view.requestMeasure();
        })
        .catch(() => {
          if (!wrap.isConnected) return;
          wrap.classList.remove('cm-atomic-image-loading');
          wrap.classList.add('cm-atomic-image-error');
        });
    }

    // Clicking the image should land the caret on the source line
    // (where the `![alt](url)` markdown lives) so the reveal happens
    // and the user can edit. CM6's default behavior for block widgets
    // places the caret at the nearest edge, which for a side:1 widget
    // is the START of the NEXT line — not the source line. We compute
    // the widget's doc position via posAtDOM, step back into the
    // preceding line (the source), and dispatch an explicit selection.
    const onPointer = (event: MouseEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const pos = view.posAtDOM(wrap);
      if (pos < 0) return;
      const target = findImageNodeRange(view, wrap)?.from ?? Math.max(0, pos - 1);
      view.focus();
      view.dispatch({
        selection: { anchor: target },
        scrollIntoView: false,
      });
    };
    wrap.addEventListener('mousedown', onPointer);
    wrap.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openImageMenu(view, wrap, this.context, this.platform, event.clientX, event.clientY);
    });
    return wrap;
  }

  // Block CM6's own mouse handling so our listener above is the sole
  // thing deciding where the caret goes.
  ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'click';
  }
}

interface ParsedImage {
  src: string;
  alt: string;
  scale: number;
  html: boolean;
}

function htmlAttribute(raw: string, name: string): string | null {
  const match = raw.match(new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, 'i'));
  return match?.[2] ?? null;
}

function parseImageNode(raw: string, nodeName: string): ParsedImage | null {
  if (nodeName === 'Image') {
    const match = raw.match(/^!\[([^\]]*)\]\(([^\s)"']+)(?:\s+["'][^)]*["'])?\)$/);
    if (!match?.[2]) return null;
    return { src: match[2], alt: match[1], scale: 100, html: false };
  }
  if (nodeName !== 'HTMLBlock' || !/^\s*<img\b/i.test(raw)) return null;
  const src = htmlAttribute(raw, 'src');
  if (!src) return null;
  const style = htmlAttribute(raw, 'style') ?? '';
  const zoom = /(?:^|;)\s*zoom\s*:\s*(\d+(?:\.\d+)?)%/i.exec(style);
  const scale = zoom ? Number(zoom[1]) : 100;
  return {
    src,
    alt: htmlAttribute(raw, 'alt') ?? '',
    scale: Number.isFinite(scale) && scale > 0 ? scale : 100,
    html: true,
  };
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function findImageNodeRange(
  view: EditorView,
  wrap: HTMLElement,
): { from: number; to: number; image: ParsedImage } | null {
  const pos = view.posAtDOM(wrap);
  if (pos < 0) return null;
  const line = view.state.doc.lineAt(Math.min(pos, view.state.doc.length));
  const tree = syntaxTree(view.state);
  let found: { from: number; to: number; image: ParsedImage } | null = null;
  tree.iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (node.name !== 'Image' && node.name !== 'HTMLBlock') return;
      const raw = view.state.doc.sliceString(node.from, node.to);
      const image = parseImageNode(raw, node.name);
      if (image) found = { from: node.from, to: node.to, image };
    },
  });
  return found;
}

function openImageMenu(
  view: EditorView,
  wrap: HTMLElement,
  context: AtomicDocumentContext,
  platform: AtomicPlatformServices,
  x: number,
  y: number,
): void {
  const range = findImageNodeRange(view, wrap);
  if (!range) return;
  const menu = document.createElement('div');
  menu.className = 'cm-atomic-table-menu cm-atomic-image-menu';
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    menu.remove();
    document.removeEventListener('mousedown', onDocumentDown, true);
  };
  const onDocumentDown = (event: MouseEvent) => {
    if (event.target instanceof Node && menu.contains(event.target)) return;
    dismiss();
  };
  const addButton = (
    label: string,
    action: () => void | Promise<void>,
    enabled = true,
  ) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-atomic-table-menu-item';
    button.textContent = label;
    button.disabled = !enabled;
    button.addEventListener('click', () => {
      if (!enabled) return;
      void Promise.resolve(action()).catch((error) => {
        platform.reportError?.(error instanceof Error ? error.message : String(error));
      }).finally(dismiss);
    });
    menu.append(button);
  };
  for (const scale of [50, 75, 100, 125]) {
    addButton(`${scale}%`, () => {
      const current = findImageNodeRange(view, wrap) ?? range;
      const replacement =
        `<img src="${escapeHtmlAttribute(current.image.src)}" alt="${escapeHtmlAttribute(current.image.alt)}" style="zoom: ${scale}%">`;
      view.dispatch({
        changes: { from: current.from, to: current.to, insert: replacement },
        annotations: atomicTransactionOrigin.of('image'),
      });
      queueMicrotask(() => view.requestMeasure());
    });
  }
  const local = isLocalImageSource(range.image.src);
  if (platform.copyImageToAssets) {
    addButton('复制到 assets', () => mutateImageAsset(
      view,
      wrap,
      range,
      platform.copyImageToAssets!(range.image.src, context),
      platform,
    ));
  }
  if (platform.revealImage) {
    addButton('在文件管理器中显示', () => platform.revealImage!(range.image.src, context), local);
  }
  if (platform.renameImage && platform.requestText) {
    addButton('重命名图片…', async () => {
      const currentName = range.image.src.split(/[\\/]/).pop() ?? 'image.png';
      const newName = await platform.requestText!({
        title: '重命名图片',
        label: '新的图片文件名',
        value: currentName,
      });
      if (!newName || newName === currentName) return;
      await mutateImageAsset(
        view,
        wrap,
        range,
        platform.renameImage!(range.image.src, newName, context),
        platform,
      );
    }, local);
  }
  if (platform.moveImage && platform.requestText) {
    addButton('移动图片…', async () => {
      const directory = await platform.requestText!({
        title: '移动图片',
        label: '文档目录下的目标文件夹',
        value: 'assets',
      });
      if (!directory) return;
      await mutateImageAsset(
        view,
        wrap,
        range,
        platform.moveImage!(range.image.src, directory, context),
        platform,
      );
    }, local);
  }
  if (platform.setImageClipboard) {
    addButton('剪切图片文件', () => platform.setImageClipboard!(range.image.src, true, context), local);
    addButton('复制图片文件', () => platform.setImageClipboard!(range.image.src, false, context), local);
  }
  if (platform.pasteImageAsset) {
    addButton('粘贴图片文件', () => mutateImageAsset(
      view,
      wrap,
      range,
      platform.pasteImageAsset!(context),
      platform,
    ));
  }
  document.body.append(menu);
  queueMicrotask(() => document.addEventListener('mousedown', onDocumentDown, true));
}

async function mutateImageAsset(
  view: EditorView,
  wrap: HTMLElement,
  fallback: { from: number; to: number; image: ParsedImage },
  pending: Promise<import('./platform').AtomicAssetMutation>,
  platform: AtomicPlatformServices,
): Promise<void> {
  const mutation = await pending;
  const current = findImageNodeRange(view, wrap) ?? fallback;
  if (current.image.src !== fallback.image.src) {
    if (mutation.operationId && platform.undoAssetOperation) {
      await platform.undoAssetOperation(mutation.operationId);
    }
    throw new Error('图片源码已变化，请重新执行文件操作');
  }
  replaceImageWithAsset(
    view,
    current.from,
    current.to,
    serializeImage(current.image, mutation.markdownPath),
    mutation,
  );
}

function serializeImage(image: ParsedImage, source: string): string {
  if (!image.html && image.scale === 100) {
    const destination = /[\s()]/.test(source) ? `<${source}>` : source;
    return `![${image.alt.replace(/\\/g, '\\\\').replace(/]/g, '\\]')}](${destination})`;
  }
  return `<img src="${escapeHtmlAttribute(source)}" alt="${escapeHtmlAttribute(image.alt)}" style="zoom: ${image.scale}%">`;
}

function isLocalImageSource(source: string): boolean {
  return !/^(?:https?:|data:|blob:)/i.test(source.trim());
}

interface ImageDecorationState {
  decorations: DecorationSet;
  parsedThrough: number;
}

function collectImageBlocks(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  from = 0,
): Range<Decoration>[] {
  const ranges: Range<Decoration>[] = [];
  const context = state.facet(atomicDocumentContextFacet);
  const platform = state.facet(atomicPlatformServicesFacet);
  tree.iterate({
    from: Math.max(0, from - 1),
    to: tree.length,
    enter: (node) => {
      if (node.name !== 'Image' && node.name !== 'HTMLBlock') return;
      if (node.to <= from) return false;
      // Skip Images inside tables — the table widget renders them
      // as inline `<img>` elements in their cells. Emitting a
      // block widget below the table row would double-render and
      // the source it points at is hidden behind the table's
      // block-replace anyway.
      for (let p = node.node.parent; p; p = p.parent) {
        if (p.name === 'Table') return;
      }
      // Slice the whole image source and regex out src / alt. This
      // handles the common shapes — `![alt](url)` and
      // `![alt](url "title")` — without us walking the lezer tree
      // for each piece. We don't go to heroic lengths on edge cases
      // (escaped parens etc.); the regex fails safely by skipping
      // the widget.
      const raw = state.doc.sliceString(node.from, node.to);
      const image = parseImageNode(raw, node.name);
      if (!image) return;
      const { alt, src, scale } = image;

      const line = state.doc.lineAt(node.from);
      const widget = new ImageWidget(
        src,
        platform.resolveImage(src, context),
        alt,
        scale,
        platform.loadImage ? () => platform.loadImage!(src, context) : null,
        context,
        platform,
      );
      if (image.html) {
        const endLine = state.doc.lineAt(node.to);
        ranges.push(
          Decoration.widget({
            widget,
            block: true,
            side: 1,
          }).range(endLine.to),
        );
      } else {
        ranges.push(Decoration.widget({
          widget,
          block: true,
          // side: 1 places the block widget after the line's content,
          // so the image appears below its source line.
          side: 1,
        }).range(line.to));
      }
    },
  });

  return ranges;
}

function buildImageBlocks(state: EditorState): ImageDecorationState {
  const target = Math.min(state.doc.length, 64 * 1024);
  const tree = ensureSyntaxTree(state, target, 12) ?? syntaxTree(state);
  return {
    decorations: Decoration.set(collectImageBlocks(state, tree), true),
    parsedThrough: tree.length,
  };
}

// Detect whether a doc change could have added, removed, or modified
// an Image node. Two cheap signals:
//
//   1. Any existing image decoration overlaps the changed range. That
//      covers edits to (or deletions of) an image already in the doc.
//   2. Any line touched by the change now contains the `![` marker.
//      That catches new images being typed AND edits that complete a
//      partially-typed image on an existing line.
//
// If neither signal fires, the change can't affect image widgets and
// we can skip `buildImageBlocks` entirely — `deco.map(tr.changes)`
// shifts existing decoration positions to the post-change doc, which
// is what we want for an unaffected edit. Turns per-keystroke cost
// from O(doc) to O(change size) on plain-prose edits of large atoms.
function changeAffectsImages(tr: Transaction, existing: DecorationSet): boolean {
  let affected = false;
  tr.changes.iterChanges((fromA, toA) => {
    if (affected) return;
    existing.between(fromA, toA, () => {
      affected = true;
      return false;
    });
  });
  if (affected) return true;

  const state = tr.state;
  tr.changes.iterChanges((_fromA, _toA, fromB, toB) => {
    if (affected) return;
    const startLine = state.doc.lineAt(fromB);
    const endLine = toB > startLine.to ? state.doc.lineAt(toB) : startLine;
    for (let n = startLine.number; n <= endLine.number; n++) {
      const text = state.doc.line(n).text;
      if (text.includes('![') || /<img\b/i.test(text)) {
        affected = true;
        break;
      }
    }
  });
  return affected;
}

const imageBlocksField = StateField.define<ImageDecorationState>({
  create: (state) => buildImageBlocks(state),
  update(value, tr) {
    // Tree-growth effect: the background parser caught up to a
    // region that wasn't parsed when we last built. Rebuild so any
    // newly-visible Image nodes get their widget.
    for (const effect of tr.effects) {
      if (effect.is(treeGrowthEffect)) {
        const tree = syntaxTree(tr.state);
        if (tree.length <= value.parsedThrough) return value;
        return {
          decorations: value.decorations.update({
            add: collectImageBlocks(tr.state, tree, value.parsedThrough),
            sort: true,
          }),
          parsedThrough: tree.length,
        };
      }
    }
    // Selection and viewport changes don't affect the widget set
    // (though they do affect whether the surrounding markdown is
    // shown, which is handled by the inline-preview ViewPlugin).
    if (!tr.docChanged) return value;
    // Most keystrokes on a large atom are in plain prose with no
    // image nearby. Map existing decorations through the change and
    // skip the full-doc walk unless the change actually touches an
    // image.
    const mapped = value.decorations.map(tr.changes);
    if (!changeAffectsImages(tr, value.decorations)) {
      return {
        decorations: mapped,
        parsedThrough: tr.changes.mapPos(value.parsedThrough, 1),
      };
    }
    return buildImageBlocks(tr.state);
  },
  provide: (f) =>
    EditorView.decorations.from(f, (value) => value.decorations),
});

export function imageBlocks(): Extension {
  return [imageBlocksField, treeProgressPlugin];
}

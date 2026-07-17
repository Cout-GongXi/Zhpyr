import { Annotation, Facet } from "@codemirror/state";

export type AtomicTransactionOrigin = "load" | "user" | "table" | "code-block" | "image" | "system";

export interface AtomicDocumentContext {
  documentId: string | null;
  documentPath: string | null;
}

export interface AtomicAssetMutation {
  operationId: string | null;
  markdownPath: string;
}

export interface AtomicClipboardImage {
  bytes: Uint8Array;
  fileName: string;
}

export interface AtomicPlatformServices {
  resolveImage(source: string, context: AtomicDocumentContext): string;
  loadImage?(source: string, context: AtomicDocumentContext): Promise<{
    url: string;
    width?: number;
    height?: number;
  }>;
  readImageMetadata?(source: string, context: AtomicDocumentContext): Promise<{ width: number; height: number } | null>;
  chooseImagePaths?(): Promise<readonly string[]>;
  readClipboardImage?(): Promise<AtomicClipboardImage | null>;
  importImagePath?(path: string, context: AtomicDocumentContext): Promise<AtomicAssetMutation>;
  importImageBytes?(
    bytes: Uint8Array,
    fileName: string,
    context: AtomicDocumentContext,
  ): Promise<AtomicAssetMutation>;
  copyImageToAssets?(source: string, context: AtomicDocumentContext): Promise<AtomicAssetMutation>;
  revealImage?(source: string, context: AtomicDocumentContext): Promise<void>;
  renameImage?(
    source: string,
    newName: string,
    context: AtomicDocumentContext,
  ): Promise<AtomicAssetMutation>;
  moveImage?(
    source: string,
    directory: string,
    context: AtomicDocumentContext,
  ): Promise<AtomicAssetMutation>;
  setImageClipboard?(source: string, cut: boolean, context: AtomicDocumentContext): Promise<void>;
  pasteImageAsset?(context: AtomicDocumentContext): Promise<AtomicAssetMutation>;
  undoAssetOperation?(operationId: string): Promise<void>;
  redoAssetOperation?(operationId: string): Promise<void>;
  requestText?(options: { title: string; label: string; value?: string }): Promise<string | null>;
  confirmAction?(options: {
    title: string;
    message: string;
    confirmText?: string;
    danger?: boolean;
  }): Promise<boolean>;
  reportError?(message: string): void;
  openExternal(url: string): void;
  writeText?(text: string): Promise<void>;
}

export const defaultAtomicPlatformServices: AtomicPlatformServices = {
  resolveImage: (source) => source,
  confirmAction: async () => false,
  writeText: async (text) => navigator.clipboard.writeText(text),
  openExternal: (url) => {
    try {
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      // Platform hosts should provide a shell-safe implementation.
    }
  },
};

export const atomicDocumentContextFacet = Facet.define<AtomicDocumentContext, AtomicDocumentContext>({
  combine: (values) => values.at(-1) ?? { documentId: null, documentPath: null },
});

export const atomicPlatformServicesFacet = Facet.define<AtomicPlatformServices, AtomicPlatformServices>({
  combine: (values) => values.at(-1) ?? defaultAtomicPlatformServices,
});

export const atomicTransactionOrigin = Annotation.define<AtomicTransactionOrigin>();

export type AtomicColorScheme = "light" | "dark";

export const atomicColorSchemeFacet = Facet.define<AtomicColorScheme, AtomicColorScheme>({
  combine: (values) => values.at(-1) ?? "light",
});

import { type EditorView, WidgetType } from "@codemirror/view";
import { Copy, createElement } from "lucide";
import {
  canonicalCodeLanguage,
  codeLanguageSuggestions,
} from "../../code-languages";

export interface CodeBlockControlRanges {
  fenceFrom: number;
  fenceTo: number;
  bodyFrom: number;
  bodyTo: number;
  infoFrom: number | null;
  infoTo: number | null;
  infoInsertAt: number;
}

export class CodeBlockControlsWidget extends WidgetType {
  private cleanup: (() => void) | null = null;

  constructor(
    readonly ranges: CodeBlockControlRanges,
    readonly language: string,
    readonly active: boolean,
  ) {
    super();
  }

  eq(other: CodeBlockControlsWidget): boolean {
    return JSON.stringify(other.ranges) === JSON.stringify(this.ranges)
      && other.language === this.language && other.active === this.active;
  }

  toDOM(view: EditorView): HTMLElement {
    const anchor = document.createElement("span");
    anchor.className = "cm-md-code-controls-anchor";

    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "cm-md-code-copy-button";
    copy.title = "复制代码块内容";
    copy.setAttribute("aria-label", "复制代码块内容");
    copy.append(createElement(Copy, { width: 15, height: 15, "aria-hidden": "true" }));
    copy.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const code = view.state.doc.sliceString(this.ranges.bodyFrom, this.ranges.bodyTo);
      void navigator.clipboard.writeText(code);
    });
    anchor.append(copy);

    if (this.active) anchor.append(this.languageCombobox(view));

    view.requestMeasure({
      key: anchor,
      read: () => {
        if (typeof Range.prototype.getClientRects !== "function") return null;
        const top = view.coordsAtPos(this.ranges.fenceFrom)?.top;
        const bottom = view.coordsAtPos(this.ranges.fenceTo)?.bottom;
        return top === undefined || bottom === undefined ? null : Math.max(24, bottom - top - 30);
      },
      write: (offset) => {
        if (offset !== null && anchor.isConnected) {
          anchor.style.setProperty("--code-controls-bottom-offset", `${offset}px`);
        }
      },
    });

    const updateHover = (event: PointerEvent) => {
      const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
      anchor.classList.toggle(
        "is-code-hovered",
        position !== null && position >= this.ranges.fenceFrom && position <= this.ranges.fenceTo,
      );
    };
    const clearHover = () => anchor.classList.remove("is-code-hovered");
    view.scrollDOM.addEventListener("pointermove", updateHover);
    view.scrollDOM.addEventListener("pointerleave", clearHover);
    this.cleanup = () => {
      view.scrollDOM.removeEventListener("pointermove", updateHover);
      view.scrollDOM.removeEventListener("pointerleave", clearHover);
    };
    return anchor;
  }

  destroy(): void {
    this.cleanup?.();
    this.cleanup = null;
  }

  ignoreEvent(): boolean {
    return true;
  }

  private languageCombobox(view: EditorView): HTMLElement {
    const wrapper = document.createElement("span");
    wrapper.className = "cm-md-code-language-combobox";
    const input = document.createElement("input");
    input.type = "text";
    input.value = this.language;
    input.placeholder = "语言";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    const options = document.createElement("span");
    options.className = "cm-md-code-language-options";
    options.setAttribute("role", "listbox");

    const refresh = () => {
      options.replaceChildren();
      for (const definition of codeLanguageSuggestions(input.value)) {
        const option = document.createElement("button");
        option.type = "button";
        option.textContent = definition.name;
        option.dataset.languageId = definition.id;
        option.setAttribute("role", "option");
        option.addEventListener("mousedown", (event) => {
          if (event.button !== 0 || view.composing) return;
          event.preventDefault();
          event.stopPropagation();
          this.selectLanguage(view, definition.id);
        });
        options.append(option);
      }
      const expanded = options.childElementCount > 0 && document.activeElement === input;
      input.setAttribute("aria-expanded", String(expanded));
      options.classList.toggle("is-open", expanded);
    };
    input.addEventListener("focus", refresh);
    input.addEventListener("input", refresh);
    input.addEventListener("blur", () => {
      input.setAttribute("aria-expanded", "false");
      options.classList.remove("is-open");
    });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || view.composing) return;
      const definition = canonicalCodeLanguage(input.value);
      if (!definition) return;
      event.preventDefault();
      event.stopPropagation();
      this.selectLanguage(view, definition.id);
    });
    wrapper.append(input, options);
    return wrapper;
  }

  private selectLanguage(view: EditorView, language: string): void {
    const change = this.ranges.infoFrom === null || this.ranges.infoTo === null
      ? { from: this.ranges.infoInsertAt, insert: language }
      : { from: this.ranges.infoFrom, to: this.ranges.infoTo, insert: language };
    view.dispatch({ changes: change, userEvent: "input.code-language" });
    view.focus();
  }
}

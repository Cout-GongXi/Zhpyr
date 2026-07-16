import { type EditorView, WidgetType } from "@codemirror/view";
import { Check, Copy, createElement } from "lucide";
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
  private feedbackTimer = 0;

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
    anchor.classList.toggle("is-code-active", this.active);

    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "cm-md-code-copy-button";
    copy.title = "复制代码块内容";
    copy.setAttribute("aria-label", "复制代码块内容");
    copy.setAttribute("aria-live", "polite");
    copy.append(createElement(Copy, { width: 15, height: 15, "aria-hidden": "true" }));
    copy.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
    });
    copy.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const code = view.state.doc.sliceString(this.ranges.bodyFrom, this.ranges.bodyTo);
      void navigator.clipboard.writeText(code).then(
        () => this.showCopyFeedback(copy, true),
        () => this.showCopyFeedback(copy, false),
      );
    });
    anchor.append(copy);

    anchor.append(this.languageCombobox(view));
    return anchor;
  }

  destroy(): void {
    if (this.feedbackTimer) window.clearTimeout(this.feedbackTimer);
    this.feedbackTimer = 0;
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
    let selectedIndex = -1;
    let visibleDefinitions = codeLanguageSuggestions(input.value);

    const close = () => {
      selectedIndex = -1;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      options.classList.remove("is-open");
    };

    const selectHighlighted = () => {
      const definition = visibleDefinitions[selectedIndex]
        ?? canonicalCodeLanguage(input.value);
      if (!definition || view.composing) return false;
      this.selectLanguage(view, definition.id);
      return true;
    };

    const refresh = (keepOpen = document.activeElement === input) => {
      options.replaceChildren();
      visibleDefinitions = codeLanguageSuggestions(input.value);
      if (selectedIndex >= visibleDefinitions.length) selectedIndex = -1;
      for (const [index, definition] of visibleDefinitions.entries()) {
        const option = document.createElement("button");
        option.type = "button";
        option.textContent = definition.name;
        option.dataset.languageId = definition.id;
        option.setAttribute("role", "option");
        option.id = `cm-md-code-language-${this.ranges.fenceFrom}-${index}`;
        const highlighted = index === selectedIndex;
        option.classList.toggle("is-highlighted", highlighted);
        option.setAttribute("aria-selected", String(highlighted));
        option.addEventListener("mousedown", (event) => {
          if (event.button !== 0 || view.composing) return;
          event.preventDefault();
          event.stopPropagation();
          this.selectLanguage(view, definition.id);
        });
        options.append(option);
      }
      const expanded = options.childElementCount > 0 && keepOpen;
      input.setAttribute("aria-expanded", String(expanded));
      const highlighted = options.children.item(selectedIndex);
      if (highlighted?.id) input.setAttribute("aria-activedescendant", highlighted.id);
      else input.removeAttribute("aria-activedescendant");
      options.classList.toggle("is-open", expanded);
    };
    input.addEventListener("focus", () => refresh(true));
    input.addEventListener("input", () => {
      selectedIndex = visibleDefinitions.length ? 0 : -1;
      refresh(true);
    });
    input.addEventListener("blur", close);
    input.addEventListener("keydown", (event) => {
      if (view.composing) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (visibleDefinitions.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        selectedIndex = selectedIndex < 0
          ? (direction > 0 ? 0 : visibleDefinitions.length - 1)
          : (selectedIndex + direction + visibleDefinitions.length) % visibleDefinitions.length;
        refresh(true);
        const highlighted = options.children.item(selectedIndex);
        if (highlighted instanceof HTMLElement && typeof highlighted.scrollIntoView === "function") {
          highlighted.scrollIntoView({ block: "nearest" });
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
        input.blur();
        return;
      }
      if (event.key !== "Enter") return;
      event.preventDefault();
      event.stopPropagation();
      selectHighlighted();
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

  private showCopyFeedback(button: HTMLButtonElement, copied: boolean): void {
    if (!button.isConnected) return;
    if (this.feedbackTimer) window.clearTimeout(this.feedbackTimer);
    button.classList.toggle("is-copied", copied);
    button.classList.toggle("is-copy-error", !copied);
    button.title = copied ? "已复制" : "复制失败";
    button.setAttribute("aria-label", copied ? "代码块已复制" : "代码块复制失败");
    if (copied) {
      button.replaceChildren(
        createElement(Check, { width: 15, height: 15, "aria-hidden": "true" }),
      );
    }
    this.feedbackTimer = window.setTimeout(() => {
      this.feedbackTimer = 0;
      if (!button.isConnected) return;
      button.classList.remove("is-copied", "is-copy-error");
      button.title = "复制代码块内容";
      button.setAttribute("aria-label", "复制代码块内容");
      button.replaceChildren(
        createElement(Copy, { width: 15, height: 15, "aria-hidden": "true" }),
      );
    }, 1_500);
  }
}

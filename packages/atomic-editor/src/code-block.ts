import { ensureSyntaxTree, LanguageDescription, syntaxTree } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Prec, Transaction, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { atomicPlatformServicesFacet, atomicTransactionOrigin } from './platform';

interface CodeLanguage { value: string; label: string; aliases?: readonly string[] }

const propertiesLanguage = languages.find((language) => language.name === 'Properties files');
const environmentLanguage = propertiesLanguage
  ? LanguageDescription.of({
      name: 'Environment variables',
      alias: ['env', 'dotenv'],
      extensions: ['env'],
      load: () => propertiesLanguage.load(),
    })
  : null;

/**
 * Official CodeMirror language descriptions used both by the Markdown mixed
 * parser and the language input. Keeping the two surfaces on the same registry
 * prevents the UI from promising a language that the parser cannot highlight.
 */
export const CODE_LANGUAGE_DESCRIPTIONS: readonly LanguageDescription[] = [
  ...(environmentLanguage ? [environmentLanguage] : []),
  ...languages,
];

const preferredValues = new Map<string, string>([
  ['Environment variables', 'env'],
  ['C++', 'cpp'],
  ['C#', 'csharp'],
  ['Shell', 'bash'],
]);

function languageValue(description: LanguageDescription): string {
  const preferred = preferredValues.get(description.name);
  if (preferred) return preferred;
  const canonicalName = description.name.toLowerCase();
  const aliases = description.alias.filter((alias) => !/\s/.test(alias));
  return aliases.find((alias) => alias === canonicalName)
    ?? aliases.at(-1)
    ?? canonicalName.split(/\s+/)[0];
}

const commonLanguageOrder = [
  'javascript', 'typescript', 'python', 'java', 'cpp', 'csharp', 'rust', 'go',
  'bash', 'json', 'html', 'css', 'sql', 'yaml', 'markdown', 'env',
];

export const CODE_LANGUAGES: readonly CodeLanguage[] = CODE_LANGUAGE_DESCRIPTIONS
  .map((description) => ({
    value: languageValue(description),
    label: description.name,
    aliases: [...description.alias, ...description.extensions],
  }))
  .sort((left, right) => {
    const leftRank = commonLanguageOrder.indexOf(left.value);
    const rightRank = commonLanguageOrder.indexOf(right.value);
    if (leftRank >= 0 || rightRank >= 0) {
      if (leftRank < 0) return 1;
      if (rightRank < 0) return -1;
      return leftRank - rightRank;
    }
    return left.label.localeCompare(right.label, 'en');
  });

export function languageSuggestions(query: string): readonly CodeLanguage[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return CODE_LANGUAGES.slice(0, 10);
  const candidates = (entry: CodeLanguage) => [entry.value, entry.label, ...(entry.aliases ?? [])]
    .map((value) => value.toLowerCase());
  const starts = CODE_LANGUAGES.filter((entry) => candidates(entry).some((value) => value.startsWith(normalized)));
  const contains = CODE_LANGUAGES.filter((entry) => !starts.includes(entry) && candidates(entry).some((value) => value.includes(normalized)));
  return [...starts, ...contains].slice(0, 10);
}

interface FenceInfo {
  lineFrom: number; lineTo: number; prefix: string; language: string; suffix: string;
  contentFrom: number; contentTo: number;
}

function fenceInfo(view: EditorView, from: number, to: number): FenceInfo | null {
  const first = view.state.doc.lineAt(from);
  const match = first.text.match(/^(\s*)(`{3,}|~{3,})(.*)$/);
  if (!match) return null;
  const info = match[3].trimStart();
  const language = info.match(/^[^\s]+/)?.[0] ?? '';
  if (language.toLowerCase() === 'mermaid') return null;
  const last = view.state.doc.lineAt(Math.max(from, to - 1));
  const hasClosingFence = last.number > first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text);
  const contentFrom = Math.min(view.state.doc.length, first.to + 1);
  return {
    lineFrom: first.from, lineTo: first.to, prefix: `${match[1]}${match[2]}`, language,
    suffix: language ? info.slice(language.length) : '', contentFrom,
    contentTo: hasClosingFence ? Math.max(contentFrom, last.from - 1) : to,
  };
}

class CodeHeaderWidget extends WidgetType {
  private copiedTimer: number | undefined;
  constructor(readonly info: FenceInfo) { super(); }
  eq(other: CodeHeaderWidget): boolean {
    return other.info.lineFrom === this.info.lineFrom && other.info.lineTo === this.info.lineTo &&
      other.info.language === this.info.language && other.info.suffix === this.info.suffix &&
      other.info.contentFrom === this.info.contentFrom && other.info.contentTo === this.info.contentTo;
  }
  toDOM(view: EditorView): HTMLElement {
    const header = document.createElement('span');
    header.className = 'cm-atomic-code-header';
    const languageWrap = document.createElement('span');
    languageWrap.className = 'cm-atomic-code-language-wrap';
    const input = document.createElement('input');
    input.className = 'cm-atomic-code-language';
    input.value = this.info.language;
    input.placeholder = 'language';
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', '代码块语言');
    const suggestions = document.createElement('div');
    suggestions.className = 'cm-atomic-code-suggestions';
    suggestions.hidden = true;
    let activeIndex = 0;

    const renderSuggestions = () => {
      const entries = languageSuggestions(input.value);
      suggestions.replaceChildren();
      activeIndex = Math.min(activeIndex, Math.max(0, entries.length - 1));
      entries.forEach((entry, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cm-atomic-code-suggestion';
        button.classList.toggle('is-active', index === activeIndex);
        button.textContent = entry.label;
        button.dataset.value = entry.value;
        button.addEventListener('pointerdown', (event) => event.preventDefault());
        button.addEventListener('click', () => {
          input.value = entry.value;
          commitLanguage(view, this.info, entry.value);
          suggestions.hidden = true;
        });
        suggestions.appendChild(button);
      });
      suggestions.hidden = entries.length === 0;
    };
    const acceptActive = (): boolean => {
      const button = suggestions.children[activeIndex] as HTMLButtonElement | undefined;
      if (!button?.dataset.value || suggestions.hidden) return false;
      input.value = button.dataset.value;
      commitLanguage(view, this.info, input.value);
      suggestions.hidden = true;
      return true;
    };
    input.addEventListener('focus', renderSuggestions);
    input.addEventListener('input', () => { activeIndex = 0; renderSuggestions(); });
    input.addEventListener('blur', () => window.setTimeout(() => {
      suggestions.hidden = true;
      commitLanguage(view, this.info, input.value);
    }, 0));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const count = suggestions.childElementCount;
        if (count) activeIndex = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
        renderSuggestions();
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        if (acceptActive()) event.preventDefault(); else commitLanguage(view, this.info, input.value);
      } else if (event.key === 'Escape') {
        event.preventDefault(); suggestions.hidden = true; input.blur();
      }
    });
    languageWrap.append(input, suggestions);

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'cm-atomic-code-copy';
    copy.title = '复制代码';
    copy.setAttribute('aria-label', '复制代码');
    const copyIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
    const checkIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
    copy.innerHTML = copyIcon;
    copy.addEventListener('click', async () => {
      const text = view.state.doc.sliceString(this.info.contentFrom, Math.min(this.info.contentTo, view.state.doc.length));
      const platform = view.state.facet(atomicPlatformServicesFacet);
      await platform.writeText?.(text);
      copy.innerHTML = checkIcon;
      copy.classList.add('is-copied');
      if (this.copiedTimer !== undefined) window.clearTimeout(this.copiedTimer);
      this.copiedTimer = window.setTimeout(() => {
        copy.innerHTML = copyIcon; copy.classList.remove('is-copied'); this.copiedTimer = undefined;
      }, 1500);
    });
    header.append(languageWrap, copy);
    return header;
  }
  destroy(): void { if (this.copiedTimer !== undefined) window.clearTimeout(this.copiedTimer); }
  ignoreEvent(): boolean { return true; }
}

function commitLanguage(view: EditorView, info: FenceInfo, input: string): void {
  const language = input.trim().replace(/\s+/g, '');
  const currentLine = view.state.doc.lineAt(Math.min(info.lineFrom, view.state.doc.length));
  if (currentLine.from !== info.lineFrom) return;
  const next = `${info.prefix}${language}${info.suffix}`;
  if (currentLine.text === next) return;
  view.dispatch({
    changes: { from: currentLine.from, to: currentLine.to, insert: next },
    annotations: [Transaction.userEvent.of('input.type'), atomicTransactionOrigin.of('code-block')],
  });
}

function buildDecorations(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const visibleTo = Math.max(0, ...view.visibleRanges.map((range) => range.to));
  const tree = ensureSyntaxTree(view.state, visibleTo, 16) ?? syntaxTree(view.state);
  for (const visible of view.visibleRanges) tree.iterate({
    from: visible.from, to: visible.to,
    enter: (node) => {
      if (node.name !== 'FencedCode') return;
      const info = fenceInfo(view, node.from, node.to);
      if (!info) return;
      const first = view.state.doc.lineAt(info.lineFrom);
      const last = view.state.doc.lineAt(Math.max(info.lineFrom, node.to - 1));
      const hasClosingFence = last.number > first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text);
      const firstContentNumber = first.number + 1;
      const lastContentNumber = hasClosingFence ? last.number - 1 : last.number;
      const hasContentLine = firstContentNumber <= lastContentNumber;
      const openingClass = hasContentLine
        ? 'cm-atomic-code-opening-line'
        : 'cm-atomic-code-opening-line cm-atomic-code-empty';
      ranges.push(Decoration.widget({ widget: new CodeHeaderWidget(info), side: -1 }).range(info.lineFrom));
      ranges.push(Decoration.line({ class: openingClass }).range(info.lineFrom));
      if (hasContentLine) {
        const firstContent = view.state.doc.line(firstContentNumber);
        const lastContent = view.state.doc.line(lastContentNumber);
        const contentClass = firstContent.number === lastContent.number
          ? 'cm-atomic-code-first-content cm-atomic-code-last-content'
          : 'cm-atomic-code-first-content';
        ranges.push(Decoration.line({ class: contentClass }).range(firstContent.from));
        if (lastContent.number !== firstContent.number) {
          ranges.push(Decoration.line({ class: 'cm-atomic-code-last-content' }).range(lastContent.from));
        }
      }
      if (hasClosingFence) {
        const nextLine = last.to < view.state.doc.length
          ? view.state.doc.lineAt(last.to + 1)
          : null;
        const className = nextLine?.text.trim() === ''
          ? 'cm-atomic-code-closing-line cm-atomic-code-closing-before-blank'
          : 'cm-atomic-code-closing-line';
        ranges.push(Decoration.line({ class: className }).range(last.from));
      }
      return false;
    },
  });
  return Decoration.set(ranges, true);
}

function protectCodeLanguageAtBodyStart(view: EditorView): boolean {
  const selection = view.state.selection.main;
  if (!selection.empty) return false;
  const line = view.state.doc.lineAt(selection.head);
  if (selection.head !== line.from || line.number <= 1) return false;
  const opening = view.state.doc.line(line.number - 1);
  if (!/^\s*(`{3,}|~{3,}).*$/.test(opening.text)) return false;

  // The opening fence and its language are intentionally hidden in live
  // preview. Swallow Backspace at the first body position so the browser
  // cannot merge the body into that hidden line. The header input remains
  // the only WYSIWYG surface that changes the language token.
  return true;
}

export function codeBlockEditing(): Extension {
  const decorations = ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = buildDecorations(view); }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) this.decorations = buildDecorations(update.view);
    }
  }, { decorations: (plugin) => plugin.decorations });
  return [
    decorations,
    Prec.highest(keymap.of([{ key: 'Backspace', run: protectCodeLanguageAtBodyStart }])),
  ];
}

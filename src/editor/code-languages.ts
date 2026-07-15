import {
  LanguageDescription,
  LanguageSupport,
  StreamLanguage,
} from "@codemirror/language";

export interface CodeLanguageDefinition {
  id: string;
  aliases: readonly string[];
  name: string;
  load: () => Promise<LanguageSupport>;
}

export const codeLanguageRegistry: readonly CodeLanguageDefinition[] = [
  language("javascript", ["js"], "JavaScript", async () => (await import("@codemirror/lang-javascript")).javascript()),
  language("typescript", ["ts"], "TypeScript", async () => (await import("@codemirror/lang-javascript")).javascript({ typescript: true })),
  language("jsx", [], "JSX", async () => (await import("@codemirror/lang-javascript")).javascript({ jsx: true })),
  language("tsx", [], "TSX", async () => (await import("@codemirror/lang-javascript")).javascript({ jsx: true, typescript: true })),
  language("json", [], "JSON", async () => (await import("@codemirror/lang-json")).json()),
  language("html", ["htm"], "HTML", async () => (await import("@codemirror/lang-html")).html()),
  language("css", [], "CSS", async () => (await import("@codemirror/lang-css")).css()),
  language("vue", [], "Vue", async () => (await import("@codemirror/lang-vue")).vue()),
  language("java", [], "Java", async () => (await import("@codemirror/lang-java")).java()),
  language("python", ["py"], "Python", async () => (await import("@codemirror/lang-python")).python()),
  language("c", [], "C", async () => (await import("@codemirror/lang-cpp")).cpp()),
  language("cpp", ["c++", "cc", "cxx"], "C++", async () => (await import("@codemirror/lang-cpp")).cpp()),
  language("rust", ["rs"], "Rust", async () => (await import("@codemirror/lang-rust")).rust()),
  language("go", ["golang"], "Go", async () => (await import("@codemirror/lang-go")).go()),
  language("sql", [], "SQL", async () => (await import("@codemirror/lang-sql")).sql()),
  language("shell", ["sh", "bash", "zsh"], "Shell", async () => {
    const { shell } = await import("@codemirror/legacy-modes/mode/shell");
    return new LanguageSupport(StreamLanguage.define(shell));
  }),
  language("yaml", ["yml"], "YAML", async () => (await import("@codemirror/lang-yaml")).yaml()),
  language("xml", [], "XML", async () => (await import("@codemirror/lang-xml")).xml()),
  language("markdown", ["md"], "Markdown", async () => (await import("@codemirror/lang-markdown")).markdown()),
];

export const codeLanguageDescriptions = codeLanguageRegistry.map((definition) =>
  LanguageDescription.of({
    name: definition.name,
    alias: [definition.id, ...definition.aliases],
    load: definition.load,
  }),
);

export function codeLanguageSuggestions(prefix: string): readonly CodeLanguageDefinition[] {
  const normalized = prefix.trim().toLowerCase();
  return codeLanguageRegistry.filter((definition) =>
    !normalized || definition.id.startsWith(normalized)
      || definition.name.toLowerCase().startsWith(normalized)
      || definition.aliases.some((alias) => alias.startsWith(normalized)),
  );
}

export function canonicalCodeLanguage(value: string): CodeLanguageDefinition | undefined {
  const normalized = value.trim().toLowerCase();
  return codeLanguageRegistry.find((definition) =>
    definition.id === normalized || definition.name.toLowerCase() === normalized
      || definition.aliases.includes(normalized),
  );
}

function language(
  id: string,
  aliases: readonly string[],
  name: string,
  load: () => Promise<LanguageSupport>,
): CodeLanguageDefinition {
  return { id, aliases, name, load };
}

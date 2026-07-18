function escapeText(value: string): string {
  return value.replace(/([\\`*_[\]<>])/g, "\\$1");
}

function compactBlocks(value: string): string {
  return value
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function children(node: Node, context: { inPre?: boolean } = {}): string {
  return Array.from(node.childNodes).map((child) => convertNode(child, context)).join("");
}

function tableRow(row: Element): string[] {
  return Array.from(row.querySelectorAll(":scope > th, :scope > td")).map((cell) =>
    compactBlocks(children(cell)).replace(/\|/g, "\\|").replace(/\n/g, "<br>"),
  );
}

function convertTable(table: Element): string {
  const rows = Array.from(table.querySelectorAll("tr")).map(tableRow).filter((row) => row.length);
  if (!rows.length) return "";
  const width = Math.max(...rows.map((row) => row.length));
  const normalized = rows.map((row) => [...row, ...Array(Math.max(0, width - row.length)).fill("")]);
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return `\n\n${line(normalized[0])}\n${line(Array(width).fill("---"))}${normalized.slice(1).map((row) => `\n${line(row)}`).join("")}\n\n`;
}

function convertList(list: Element, depth = 0): string {
  const ordered = list.tagName.toLowerCase() === "ol";
  const items = Array.from(list.children).filter((child) => child.tagName.toLowerCase() === "li");
  return items.map((item, index) => {
    const nested = Array.from(item.children).filter((child) => ["ol", "ul"].includes(child.tagName.toLowerCase()));
    const body = Array.from(item.childNodes)
      .filter((child) => !(child instanceof Element && ["ol", "ul"].includes(child.tagName.toLowerCase())))
      .map((child) => convertNode(child))
      .join("");
    const prefix = ordered ? `${index + 1}. ` : "- ";
    const indentation = "  ".repeat(depth);
    const nestedText = nested.map((child) => `\n${convertList(child, depth + 1)}`).join("");
    return `${indentation}${prefix}${compactBlocks(body)}${nestedText}`;
  }).join("\n");
}

function convertNode(node: Node, context: { inPre?: boolean } = {}): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const value = node.textContent ?? "";
    return context.inPre ? value : escapeText(value.replace(/\s+/g, " "));
  }
  if (!(node instanceof Element)) return "";
  const tag = node.tagName.toLowerCase();
  if (["script", "style", "meta", "link", "noscript"].includes(tag)) return "";
  if (tag === "br") return "  \n";
  if (/^h[1-6]$/.test(tag)) return `\n\n${"#".repeat(Number(tag[1]))} ${compactBlocks(children(node))}\n\n`;
  if (["strong", "b"].includes(tag)) return `**${children(node)}**`;
  if (["em", "i"].includes(tag)) return `*${children(node)}*`;
  if (tag === "del" || tag === "s" || tag === "strike") return `~~${children(node)}~~`;
  if (tag === "u") return `<u>${children(node)}</u>`;
  if (tag === "code" && node.parentElement?.tagName.toLowerCase() !== "pre") return `\`${children(node, { inPre: true }).replace(/`/g, "\\`")}\``;
  if (tag === "pre") {
    const code = node.textContent?.replace(/\n$/, "") ?? "";
    const language = node.querySelector("code")?.className.match(/(?:language-|lang-)([\w+-]+)/)?.[1] ?? "";
    const fence = code.includes("```") ? "````" : "```";
    return `\n\n${fence}${language}\n${code}\n${fence}\n\n`;
  }
  if (tag === "a") {
    const label = compactBlocks(children(node));
    const href = node.getAttribute("href") ?? "";
    return href ? `[${label}](${href})` : label;
  }
  if (tag === "img") {
    const source = node.getAttribute("src") ?? "";
    return source ? `![${node.getAttribute("alt") ?? ""}](${source})` : "";
  }
  if (tag === "blockquote") {
    return `\n\n${compactBlocks(children(node)).split("\n").map((line) => `> ${line}`).join("\n")}\n\n`;
  }
  if (tag === "ol" || tag === "ul") return `\n\n${convertList(node)}\n\n`;
  if (tag === "table") return convertTable(node);
  if (tag === "hr") return "\n\n---\n\n";
  if (["p", "div", "section", "article", "header", "footer", "main"].includes(tag)) return `\n\n${children(node)}\n\n`;
  return children(node, context);
}

/** Convert semantic clipboard HTML to Markdown without retaining executable markup. */
export function clipboardHtmlToMarkdown(html: string): string | null {
  if (!html.trim() || typeof DOMParser === "undefined") return null;
  const document = new DOMParser().parseFromString(html, "text/html");
  const markdown = compactBlocks(children(document.body));
  return markdown || null;
}

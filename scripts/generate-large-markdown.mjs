import { mkdir, open } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const target = resolve("tmp/large-document.md");
const megabytes = Number(process.argv[2] ?? 20);
const paragraph = `## 大文档性能段落\n\n中文输入、English and Emoji 😀. **粗体**、*斜体* 与 [链接](https://example.com)。\n\n- item one\n- item two\n\n`;
const targetBytes = megabytes * 1024 * 1024;

await mkdir(dirname(target), { recursive: true });
const file = await open(target, "w");
let bytes = 0;
while (bytes < targetBytes) {
  const result = await file.write(paragraph);
  bytes += result.bytesWritten;
}
await file.close();

console.log(`${target} (${(bytes / 1024 / 1024).toFixed(1)} MiB)`);

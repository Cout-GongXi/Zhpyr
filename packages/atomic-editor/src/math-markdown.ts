import type { MarkdownConfig } from "@lezer/markdown";
import { tags } from "@lezer/highlight";

const DOLLAR = 36;

export const mathMarkdownExtension: MarkdownConfig = {
  defineNodes: [
    "InlineMath",
    { name: "BlockMath", block: true },
    { name: "MathMark", style: tags.processingInstruction },
    { name: "MathText", style: tags.string },
  ],
  parseInline: [
    {
      name: "InlineMath",
      before: "Escape",
      parse(context, next, position) {
        if (
          next !== DOLLAR ||
          context.char(position + 1) === DOLLAR ||
          /\s/.test(context.slice(position + 1, position + 2))
        ) return -1;

        for (let cursor = position + 1; cursor < context.end; cursor += 1) {
          const character = context.char(cursor);
          if (character === 10) return -1;
          if (character === 92) {
            cursor += 1;
            continue;
          }
          if (character !== DOLLAR) continue;
          if (cursor === position + 1 || /\s/.test(context.slice(cursor - 1, cursor))) {
            return -1;
          }
          return context.addElement(
            context.elt("InlineMath", position, cursor + 1, [
              context.elt("MathMark", position, position + 1),
              context.elt("MathText", position + 1, cursor),
              context.elt("MathMark", cursor, cursor + 1),
            ]),
          );
        }
        return -1;
      },
    },
  ],
  parseBlock: [
    {
      name: "BlockMath",
      before: "FencedCode",
      parse(context, line) {
        if (!/^\$\$[ \t]*$/.test(line.text.slice(line.pos))) return false;
        const from = context.lineStart + line.pos;
        const children = [context.elt("MathMark", from, from + 2)];
        let to = context.lineStart + line.text.length;

        while (context.nextLine()) {
          const rest = line.text.slice(line.pos);
          if (/^\$\$[ \t]*$/.test(rest)) {
            for (const marker of line.markers) children.push(marker);
            const closeFrom = context.lineStart + line.pos;
            children.push(context.elt("MathMark", closeFrom, closeFrom + 2));
            to = closeFrom + 2;
            context.nextLine();
            break;
          }
          for (const marker of line.markers) children.push(marker);
          const textFrom = context.lineStart + line.basePos;
          const textTo = context.lineStart + line.text.length;
          if (textFrom < textTo) children.push(context.elt("MathText", textFrom, textTo));
          to = textTo;
        }
        context.addElement(context.elt("BlockMath", from, to, children));
        return true;
      },
    },
  ],
};

import { diffArrays } from "diff";
import { memberContent } from "../../../shared/member-content";

export type DocumentFields = {
  title: string;
  content: string;
  description: string;
  category: string;
  tags: string;
  image: string;
  coverFocus?: string;
};
export function documentFields(source: DocumentFields): DocumentFields {
  const { title, content, description, category, tags, image } = source;
  return { title, content, description, category, tags, image, ...(source.coverFocus === undefined ? {} : { coverFocus: source.coverFocus }) };
}

export const tools = ["h2", "h3", "bold", "italic", "strike", "quote", "list", "numbered", "link", "inline", "code", "table", "divider", "video", "formula", "login"] as const;
export type Tool = typeof tools[number];
export function formatSelection(source: string, start: number, end: number, tool: Tool, placeholder = "…") {
  const selected = source.slice(start, end);
  const before = source.slice(0, start);
  const after = source.slice(end);
  let prefix = "";
  let suffix = "";
  let body = selected || placeholder;
  switch (tool) {
    case "bold": prefix = suffix = "**"; break;
    case "italic": prefix = suffix = "*"; break;
    case "strike": prefix = suffix = "~~"; break;
    case "inline": prefix = suffix = selected.includes("`") ? "``" : "`"; break;
    case "link": prefix = "["; suffix = "](https://)"; break;
    case "code": {
      let width = 3;
      for (const match of selected.matchAll(/^ {0,3}(`+)/gm)) width = Math.max(width, match[1].length + 1);
      const mark = "`".repeat(width);
      prefix = "\n" + mark + "\n"; suffix = "\n" + mark + "\n";
      break;
    }
    case "table": prefix = "\n| "; suffix = " | … |\n| --- | --- |\n| … | … |\n"; break;
    case "divider": prefix = "\n\n---\n\n"; body = selected; break;
    case "video": prefix = "\n\n"; body = placeholder; suffix = "\n\n"; break;
    case "formula": prefix = "\n\n$$\n"; body = selected || "E = mc^2"; suffix = "\n$$\n\n"; break;
    case "login": prefix = "\n::: login\n"; suffix = "\n:::\n"; break;
    default: {
      const marker = { h2: "## ", h3: "### ", list: "- ", numbered: "1. ", quote: "> " }[tool];
      prefix = (before && !before.endsWith("\n") ? "\n" : "") + marker;
      body = body.split("\n").map((line, i) => i ? (tool === "numbered" ? (i + 1) + ". " : marker) + line : line).join("\n");
      if (after && !after.startsWith("\n")) suffix = "\n";
    }
  }
  const content = before + prefix + body + suffix + after;
  if (tool === "login" && memberContent(content, false, false) !== memberContent(before + "\n" + after, false, false)) return null;
  return { content, start: start + prefix.length, end: start + prefix.length + body.length };
}

type Change = { left: number; right: number; removed: string[]; added: string[] };

// Keep the entire changed range visible if finding a minimal diff would block
// the editor or render hundreds of separate panels for an imported document.
function changedRange(left: string[], right: string[]): Change[] {
  let first = 0;
  while (first < left.length && left[first] === right[first]) first++;
  let a = left.length, b = right.length;
  while (a > first && b > first && left[a - 1] === right[b - 1]) { a--; b--; }
  return [{ left: first + 1, right: first + 1, removed: left.slice(first, a), added: right.slice(first, b) }];
}

export function changedLines(previous: string, current: string): Change[] {
  if (previous === current) return [];
  const left = previous ? previous.split(/\r\n?|\n/) : [];
  const right = current ? current.split(/\r\n?|\n/) : [];
  const edits = diffArrays(left, right, { timeout: 40, maxEditLength: 400 });
  if (!edits) return changedRange(left, right);
  const changes: Change[] = [];
  let group: Change | undefined;
  let a = 1, b = 1;
  for (const edit of edits) {
    if (!edit.added && !edit.removed) {
      group = undefined;
    } else {
      if (!group) {
        if (changes.length === 100) return changedRange(left, right);
        group = { left: a, right: b, removed: [], added: [] };
        changes.push(group);
      }
      if (edit.added) group.added = edit.value;
      else group.removed = edit.value;
    }
    if (!edit.added) a += edit.count;
    if (!edit.removed) b += edit.count;
  }
  return changes;
}

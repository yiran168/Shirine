import { parseMemberContent } from "../../../shared/member-content";
import { proseBlocks } from "./editor-markdown";
import { safeContext, specialSyntax, buildRequest, type Surface } from "./writing-assistant";

export type ReviewTask = "polish" | "format" | "translate";
export type Paragraph = { id: number; start: number; end: number; text: string };
export type Change = Paragraph & { proposed: string };
export const reviewsProse = (task: string): task is ReviewTask =>
  task === "polish" || task === "format" || task === "translate";

function safeText(text: string) {
  return Boolean(text.trim()) && !specialSyntax(text) && !safeContext(text).filtered &&
    !/\[|\]|\x60|\$|⟦|⟧|:::|[<>]|\\(?:\(|\)|\[|\])|^ {4}|^\t|^ *\||\u0000/m.test(text);
}

/** Work in offsets of the exact editor snapshot, never in offsets of the
 * filtered prompt. A missing or repeated paragraph cannot shift subsequent edits. */
export function planParagraphs(source: string) {
  const eligible: Paragraph[] = [];
  const lines = source.split(/\r\n?|\n/);
  const starts: number[] = [];
  const visible = new Set<number>();
  const blocked = new Set<number>();
  const parsed = parseMemberContent(source, false, false, start => visible.add(start));
  let offset = 0, math = false, containers = 0, front = false;
  for (const [i, line] of lines.entries()) {
    starts.push(offset);
    const show = !parsed.hasMemberContent || visible.has(offset);
    offset += line.length;
    offset += source.startsWith("\r\n", offset) ? 2 : 1;
    if (!show) { blocked.add(i); continue; }
    if (!i && /^---\s*$/.test(line)) front = true;
    if (front) {
      if (i && /^(?:---|\.\.\.)\s*$/.test(line)) front = false;
      blocked.add(i); continue;
    }
    if (math || containers || /^\s*:::/u.test(line)) blocked.add(i);
    if (/^\s*:::\s*\w/.test(line)) containers++;
    if (/^\s*:::+\s*$/.test(line)) containers = Math.max(0, containers - 1);
    if (((line.match(/\$\$|\\[\[\]]/g) || []).length % 2) === 1) math = !math;
  }
  try {
    for (const [from, to] of proseBlocks(source)) {
      if (from === to || starts[from] === undefined || starts[to - 1] === undefined) continue;
      let unsafe = false;
      for (let i = from; i < to; i++) if (blocked.has(i)) { unsafe = true; break; }
      if (unsafe) continue;
      let start = starts[from], end = starts[to - 1] + lines[to - 1].length;
      const block = source.slice(start, end);
      if (!safeText(block)) continue;
      start += block.length - block.trimStart().length;
      end -= block.length - block.trimEnd().length;
      eligible.push({ id: eligible.length + 1, start, end, text: source.slice(start, end) });
    }
  } catch { return []; }
  return eligible;
}

export function paragraphRequest(task: ReviewTask, surface: Surface, instruction: string, plan: Paragraph[], lang: string) {
  const { systemPrompt } = buildRequest(task, surface, instruction, "", lang);
  return {
    systemPrompt: systemPrompt + " 段落模式：逐段独立处理，保留各自 id 和顺序。只输出 JSON 数组，每项为 {\"id\":数字,\"text\":修改后的段落}。不合并、不拆段，不添加链接、代码、公式或附件，未修改的段落也原样返回。",
    prompt: JSON.stringify({ instruction: safeContext(instruction).clean, paragraphs: plan.map(({id,text}) => ({ id, text: safeContext(text).clean })) }),
  };
}

export function reviewParagraphs(plan: Paragraph[], raw: string) {
  const changes: Change[] = [];
  let skipped = 0;
  let data: unknown;
  try {
    data = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*\n([\s\S]*?)\n\x60{3}$/i, "$1"));
  } catch { return {changes, skipped: plan.length}; }
  if (!Array.isArray(data)) return {changes, skipped: plan.length};
  const byId = new Map<number,unknown>();
  for (const row of data) {
    if (!Number.isSafeInteger(row?.id) || row.id < 1 || row.id > plan.length) { skipped++; continue; }
    byId.set(row.id, byId.has(row.id) ? null : row.text);
  }
  for (const p of plan) {
    const answer = byId.get(p.id);
    if (typeof answer !== "string") { skipped++; continue; }
    const proposed = answer.trim().replace(/\r\n?|\n/g, p.text.includes("\r\n") ? "\r\n" : "\n");
    if (p.text === proposed) continue;
    const checked = planParagraphs(proposed);
    if (checked.length !== 1 || checked[0].text !== proposed) { skipped++; continue; }
    changes.push({ ...p, proposed });
  }
  return {changes, skipped};
}

export function applyParagraphs(source: string, changes: Change[], selected: number[]) {
  const chosen = new Set(selected);
  let at = 0, text = "";
  for (const change of changes) {
    if (!chosen.has(change.id)) continue;
    if (change.start < at || source.slice(change.start, change.end) !== change.text) return null;
    text += source.slice(at, change.start) + change.proposed;
    at = change.end;
    chosen.delete(change.id);
  }
  return chosen.size || !at ? null : text + source.slice(at);
}

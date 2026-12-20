import { storedTags } from "../../../shared/content-tags";
import { cleanLabel, labelKey } from "../../../shared/writing-labels";
import type { WritingLabels } from "../../../shared/workbench";

function topLabels(values: string[], limit: number, max: number) {
  const ranks = new Map<string, {label: string; count: number}>();
  for (const raw of values) {
    const label = cleanLabel(raw);
    if (!label || label.length > max) continue;
    const key = labelKey(label);
    const rank = ranks.get(key);
    if (rank) rank.count++;
    else ranks.set(key, {label, count: 1});
  }
  return [...ranks.values()].sort((a,b) => b.count - a.count).slice(0,limit).map(r => r.label);
}

// Never select article bodies, drafts, gated metadata or unrelated types.
export async function writingLabels(db: D1Database, kind: "article" | "moment"): Promise<WritingLabels> {
  const source = kind === "article"
    ? "posts WHERE draft=0 AND encrypted=0 AND permission_type='public' AND coalesce(password,'')=''"
    : "moments WHERE draft=0";
  const rows = await db.prepare(`SELECT category,tags FROM ${source}
    AND length(category)<=128 AND length(tags)<=2048 ORDER BY id DESC LIMIT 200`)
    .all<{category: string; tags: string}>();
  return {
    categories: topLabels(rows.results.map(row => row.category),20,64),
    tags: topLabels(rows.results.flatMap(row => storedTags(row.tags)),32,36),
  };
}

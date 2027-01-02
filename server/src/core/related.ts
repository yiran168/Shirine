import { publishedPublicSql } from "./content-policy";
import { safeContext } from "../../../shared/writing-sources";

// Only rank published sources. Emit identifiers, never excerpts from raw Markdown.
export function terms(input: string) {
  const words = input.toLowerCase().match(/[\p{Script=Han}]{2,}|[\p{L}\p{N}]{2,50}/gu) || [];
  const all = new Set<string>();
  for (const w of words) {
    if (!/^[\p{Script=Han}]+$/u.test(w)) {
      if (!/^(?:how|and|that|for|the|this|what|with|have|from|about)$/.test(w)) all.add(w);
      continue;
    }
    for (let i = 0; i < w.length - 1; i++)
      if (!/怎么|如何|请问|什么|哪些|介绍|一下|可以|一个|以及|还有|这里|没有/.test(w.slice(i, i + 2)))
        all.add(w.slice(i, i + 2));
  }
  return [...all].slice(0, 12);
}
// Prefer a window containing several distinct query terms, even near the
// end of a long article. Only run on already filtered, public source text.
export function passage(body: string, keys: string[], limit = 1800) {
  if (body.length <= limit || !keys.length) return body.slice(0, limit);
  const lower = body.toLowerCase();
  let best = 0,
    count = 0;
  for (let pos = 0; pos < body.length; pos += Math.floor(limit / 2)) {
    const part = lower.slice(pos, pos + limit);
    const score = keys.reduce((n, key) => n + Number(part.includes(key)), 0);
    if (score > count) {
      best = pos;
      count = score;
    }
    if (count === keys.length) break;
  }
  return body.slice(best, best + limit).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, "");
}
export async function related(db: D1Database, text: string, exclude = 0) {
  const keys = terms(safeContext(text).clean.slice(0, 600));
  if (!keys.length) return [];
  const score = keys
    .map(
      () =>
        "(CASE WHEN instr(lower(p.title),?) THEN 10 WHEN instr(lower(p.tags),?) THEN 5 WHEN instr(lower(p.content),?) THEN 1 ELSE 0 END)",
    )
    .join("+");
  const rows = await db
    .prepare(
      `SELECT p.id,p.title,p.slug,(${score}) score FROM posts p
   WHERE ${publishedPublicSql("p.")} AND p.id!=? AND length(p.content)<=100000 AND instr(p.content,':::')=0
   AND instr(p.content,'{{shirine:')=0 AND NOT EXISTS (SELECT 1 FROM content_trash WHERE kind='post' AND target_id=p.id)
   ORDER BY score DESC,p.updated_at DESC LIMIT 12`,
    )
    .bind(...keys.flatMap((k) => [k, k, k]), exclude)
    .all<{ id: number; title: string; slug: string; score: number }>();
  return rows.results.filter((x) => x.score > 0 && !safeContext(x.title).filtered).slice(0, 5);
}

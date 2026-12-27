import { positiveId } from "./positive-id";

// Hono decodes the path parameter once. Keep explicit extensions for old
// permalinks while accepting Markdown-style references to a bare slug.
export function postPaths(decoded: string) {
  const raw = decoded.trim().replace(/^\/+|\/+$/g, "");
  const clean = raw.replace(/\.(md|mdx|html)$/i, "");
  const paths = [...new Set([raw, clean, "posts/" + raw, "posts/" + clean])];
  return { raw, clean, paths, id: positiveId(clean) };
}

// A backup can contain full /posts/ aliases as well as bare slugs. Reserve
// each equivalent path so restoring a draft cannot hijack a working URL.
export function reservedPostPaths(addresses: unknown[]) {
  return JSON.stringify([
    ...new Set(
      addresses.flatMap(address => {
        if (typeof address !== "string" || !address) return [];
        const { raw, paths } = postPaths(address);
        return raw.startsWith("posts/") ? [...paths, ...postPaths(raw.slice(6)).paths] : paths;
      }),
    ),
  ]);
}

// Check up to a page of links in one D1 call. A current slug always takes
// precedence over aliases and redirects. Trashed records never resolve.
export async function checkPostPaths(db: D1Database, paths: Set<string>) {
  const { results } = await db
    .prepare(
      `WITH requested AS (
    SELECT value, json_extract(value,'$.raw') path, json_extract(value,'$.clean') clean,
      json_extract(value,'$.id') fallback FROM json_each(?)
  ), available AS NOT MATERIALIZED (
    SELECT id,slug,alias,permalink,draft FROM posts p
    WHERE NOT EXISTS(SELECT 1 FROM content_trash t WHERE t.kind='post' AND t.target_id=p.id)
  )
  SELECT j.path, coalesce(
    (SELECT draft FROM available WHERE slug=j.path),
    (SELECT draft FROM available WHERE slug=j.clean),
    (SELECT p.draft FROM available p JOIN json_each(j.value,'$.paths') v
       ON v.value IN (trim(p.alias,'/'),trim(p.permalink,'/')) ORDER BY p.id LIMIT 1),
    (SELECT p.draft FROM available p JOIN post_redirects r ON p.id=r.post_id
       JOIN json_each(j.value,'$.paths') v ON v.value=r.path ORDER BY v.key LIMIT 1),
    (SELECT draft FROM available WHERE id=j.fallback)
  ) locked FROM requested j`,
    )
    .bind(JSON.stringify(Array.from(paths, postPaths)))
    .all<{ path: string; locked: number | null }>();
  return results;
}

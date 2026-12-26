import { and, eq, or, sql, type SQLWrapper } from "drizzle-orm";
import { schema, type getDb } from "../db";
import { memberContent } from "../../../shared/member-content";
import { readerSummary } from "../../../shared/content-summary";
import type { SearchBucket, SearchFilters } from "../../../shared/dto";

const posts = schema.posts;
// Importers can leave malformed or non-array JSON. Only text tags participate.
const tagArray = sql`CASE WHEN json_valid(${posts.tags}) THEN CASE WHEN json_type(${posts.tags})='array'
  THEN ${posts.tags} ELSE '[]' END ELSE '[]' END`;
export const hasTag = (tag:string) => sql`EXISTS
  (SELECT 1 FROM json_each(${tagArray}) j WHERE j.type='text' AND trim(j.value)=${tag})`;
const publicBody = and(eq(posts.draft, 0), eq(posts.permissionType, "public"),
  eq(posts.encrypted, 0), sql`coalesce(${posts.password}, '') = ''`);
const missing = sql`NOT EXISTS (SELECT 1 FROM post_public_text WHERE post_id = ${posts.id})`;

// Used in the overview response and in the editor's maintenance endpoint.
const pendingRows = `FROM posts p
  WHERE p.draft=0 AND p.permission_type='public' AND p.encrypted=0 AND coalesce(p.password,'')=''
  AND NOT EXISTS (SELECT 1 FROM post_public_text WHERE post_id=p.id)`;
export const pendingPublicText = `SELECT count(*) AS remaining ${pendingRows}`;

// Keep links and private fragments out of search, including result counts.
export function publicText(markdown: string) {
  return memberContent(markdown, false, false)
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(/(?:https?:\/\/|\/\/|\/api\/(?:upload\/)?blob\/|data:\w+\/)[^\s<>"')]+/gi, " ")
    .replace(/<[^>\n]*>/g, " ")
    .toLowerCase();
}

// The trigger invalidates this derived row even on direct imports and resets.
// Match the exact source and access rules again so a concurrent edit cannot
// put an old or newly protected paragraph back into the public index.
export function indexPublicText(d1: D1Database, key: number | string, content: string) {
  return d1.prepare(`INSERT OR REPLACE INTO post_public_text(post_id, body)
    SELECT id, ? FROM posts WHERE ${typeof key === "number" ? "id" : "slug"} = ?
    AND draft = 0 AND permission_type = 'public' AND encrypted = 0
    AND coalesce(password, '') = '' AND content = ?`).bind(publicText(content), key, content);
}

export async function backfillPublicText(d1: D1Database) {
  const rows = await d1.prepare(`SELECT p.id,p.content ${pendingRows}
    ORDER BY p.id DESC LIMIT 12`).all<{ id: number; content: string }>();
  if (!rows.results.length) return 0;
  const results = await d1.batch<{ remaining: number }>([
    ...rows.results.map(row => indexPublicText(d1, row.id, row.content)),
    d1.prepare(pendingPublicText),
  ]);
  return results[results.length - 1].results[0].remaining;
}

// Public metadata search returns a bounded excerpt from the same scrubbed text
// that was matched. Never cut a slice out of raw Markdown around a hit.
export function searchExcerpt(term: string) {
  const q = term.trim().toLowerCase();
  // Imported plain text can be searched before the background index catches up.
  // A complex legacy document is only returned after scrubbing the visible lines.
  const fragment = (source: SQLWrapper, normalized: SQLWrapper) => {
    const start = sql`max(1, instr(${normalized},${q}) - 44)`;
    return sql`(CASE WHEN ${start} > 1 THEN '…' ELSE '' END)
       || substr(${source},${start},180)
       || (CASE WHEN length(${source}) >= ${start} + 180 THEN '…' ELSE '' END)`;
  };
  return sql<string | null>`CASE WHEN ${publicBody} THEN
    CASE WHEN ${missing} AND NOT ${complex} AND instr(lower(${posts.content}),${q}) > 0
    THEN ${fragment(posts.content,sql`lower(${posts.content})`)}
    ELSE (SELECT ${fragment(sql`body`,sql`body`)}
     FROM post_public_text WHERE post_id = ${posts.id} AND instr(body,${q}) > 0)
    END END`.as("search_excerpt");
}

const complex = sql`(instr(${posts.content},':::') OR instr(${posts.content},'//')
  OR instr(lower(${posts.content}),'/api/') OR instr(${posts.content},'<')
  OR instr(${posts.content},'](') OR instr(lower(${posts.content}),'data:'))`;

// Aggregate only public keyword matches, before applying either selection.
// Keep one query for both menus, independent of the number of result pages.
export async function searchFilters(db: ReturnType<typeof getDb>, matches: SQLWrapper): Promise<SearchFilters> {
  const rows = await db.all<SearchBucket & { kind: string }>(sql`
    WITH hits AS (
      SELECT id,category,${tagArray} AS tag_list FROM posts WHERE draft=0 AND (${matches})
    ), categories AS (
      SELECT category AS label, count(*) AS count FROM hits
       WHERE length(category) BETWEEN 1 AND 100 AND trim(category) <> ''
       GROUP BY category ORDER BY count DESC, label LIMIT 100
    ), tags AS (
      SELECT trim(j.value) AS label,count(distinct h.id) AS count FROM hits h,
        json_each(h.tag_list) j
       WHERE j.type='text' AND length(trim(j.value)) BETWEEN 1 AND 100
       GROUP BY trim(j.value) ORDER BY count DESC, label LIMIT 100
    )
    SELECT 'categories' AS kind, label, count FROM categories
    UNION ALL SELECT 'tags', label, count FROM tags`);
  const filters: SearchFilters = {categories:[],tags:[]};
  for (const {kind,label,count} of rows) {
    if (/\/\/|\/api\/|data:|[\u0000-\u001f]/i.test(label)) continue;
    filters[kind === "categories" ? "categories" : "tags"].push({label,count});
  }
  return filters;
}

export async function searchPosts(db: ReturnType<typeof getDb>, term: string, admin: boolean, signedIn: boolean) {
  const q = term.trim().toLowerCase();
  const hit = (field: SQLWrapper) => sql`instr(lower(${field}), ${q}) > 0`;
  const summaryVisible = sql`(${posts.hideHomeContent}=0 OR (${posts.permissionType} <> 'password'
    AND ${posts.encrypted}=0 AND coalesce(${posts.password}, '')=''))`;
  const richSummary = sql`(instr(${posts.description},':::') OR instr(${posts.description},'//')
    OR instr(lower(${posts.description}),'/api/') OR instr(${posts.description},'<')
    OR instr(${posts.description},'](') OR instr(lower(${posts.description}),'data:'))`;
  // Plain descriptions stay in SQL. Bound the fallback even on imported sites
  // that store whole articles in this field. Never return unverified matches.
  const matchingSummaries:number[] = [];
  if (!admin) {
    let cursor:number | undefined, volume=0;
    for (let page=0; page<8; page++) {
      const rows:{id:number;description:string}[] = await db
        .select({id:posts.id,description:posts.description}).from(posts)
        .where(and(eq(posts.draft,0),summaryVisible,hit(posts.description),richSummary,
          cursor ? sql`${posts.id} < ${cursor}` : undefined)).orderBy(sql`${posts.id} DESC`).limit(16);
      for (const row of rows) {
        if (readerSummary(row.description,signedIn).toLowerCase().includes(q)) matchingSummaries.push(row.id);
        volume+=row.description.length*2;
      }
      if (rows.length<16 || volume>=2_000_000) break;
      cursor=rows[rows.length-1].id;
    }
  }

  // Read-only fallback for sites that have not opened the admin overview yet.
  // Plain text matches in SQL. For complex articles verify a bounded set in
  // memory, never using a raw Markdown hit as proof of a public match.
  const verified: number[] = [];
  let bytes = 0;
  let before: number | undefined;
  for (let page = 0; page < 8; page++) {
    const legacy: { id: number; content: string }[] = await db
      .select({ id: posts.id, content: posts.content }).from(posts)
      .where(and(publicBody, missing, before ? sql`${posts.id} < ${before}` : undefined, complex, hit(posts.content)))
      .orderBy(sql`${posts.id} DESC`).limit(12);
    for (const row of legacy) {
      if (publicText(row.content).includes(q)) verified.push(row.id);
      bytes += row.content.length * 2;
    }
    if (legacy.length < 12 || bytes >= 4_000_000) break;
    before = legacy[legacy.length - 1].id;
  }

  const title = hit(posts.title);
  const taxonomy = or(hit(posts.category), sql`EXISTS (SELECT 1 FROM json_each(${tagArray}) j
    WHERE j.type='text' AND instr(lower(j.value), ${q})>0)`);
  const description = admin ? hit(posts.description) : and(summaryVisible, hit(posts.description), or(
    sql`NOT ${richSummary}`,
    matchingSummaries.length ? sql`${posts.id} IN (SELECT value FROM json_each(${JSON.stringify(matchingSummaries)}))` : undefined,
  ));
  const order = sql`CASE
    WHEN lower(trim(${posts.title})) = ${q} THEN 0
    WHEN ${title} THEN 1 WHEN ${taxonomy} THEN 2 WHEN ${description} THEN 3 ELSE 4 END`;
  const matches = or(title, taxonomy, description,
    and(publicBody, or(
      sql`EXISTS (SELECT 1 FROM post_public_text WHERE post_id = ${posts.id} AND instr(body, ${q}) > 0)`,
      and(missing, sql`NOT ${complex}`, hit(posts.content)),
      verified.length ? and(missing, sql`${posts.id} IN (SELECT value FROM json_each(${JSON.stringify(verified)}))`) : undefined,
    )));
  return { matches, order };
}

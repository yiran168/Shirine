import { and, eq, or, sql, type SQLWrapper } from "drizzle-orm";
import { schema, type getDb } from "../db";
import { memberContent } from "../../../shared/member-content";

const posts = schema.posts;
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

export async function searchPosts(db: ReturnType<typeof getDb>, term: string, admin: boolean, signedIn: boolean) {
  const q = term.trim().toLowerCase();
  const hit = (field: SQLWrapper) => sql`instr(lower(${field}), ${q}) > 0`;
  const summary = admin ? undefined : and(
    sql`(${posts.hideHomeContent}=0 OR (${posts.permissionType} <> 'password'
      AND ${posts.encrypted}=0 AND coalesce(${posts.password}, '')=''))`,
    signedIn ? undefined : sql`lower(${posts.description}) NOT LIKE '%:::%login%'`,
  );

  // Read-only fallback for sites that have not opened the admin overview yet.
  // Plain text matches in SQL. For complex articles verify a bounded set in
  // memory, never using a raw Markdown hit as proof of a public match.
  const complex = sql`(instr(${posts.content},':::') OR instr(${posts.content},'//')
    OR instr(lower(${posts.content}),'/api/') OR instr(${posts.content},'<')
    OR instr(${posts.content},'](') OR instr(lower(${posts.content}),'data:'))`;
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

  return or(hit(posts.title), hit(posts.category), hit(posts.tags),
    and(summary, hit(posts.description)),
    and(publicBody, or(
      sql`EXISTS (SELECT 1 FROM post_public_text WHERE post_id = ${posts.id} AND instr(body, ${q}) > 0)`,
      and(missing, sql`NOT ${complex}`, hit(posts.content)),
      verified.length ? and(missing, sql`${posts.id} IN (SELECT value FROM json_each(${JSON.stringify(verified)}))`) : undefined,
    )));
}

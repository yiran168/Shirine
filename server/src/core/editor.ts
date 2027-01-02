import { and, eq, sql } from "drizzle-orm";
import { schema, type getDb } from "../db";
import { digest } from "./crypto";
import { activeManager } from "./review-access";
import { indexPublicText } from "./post-search";

type Post = typeof schema.posts.$inferSelect;
type Update = Partial<typeof schema.posts.$inferInsert>;
const fields = ["title", "content", "description", "image", "coverFocus", "category", "tags"] as const;

// Timestamps only distinguish seconds. Also guard the exact fields the editor read.
// Comment policy has its own endpoint and may change while the article is open.
const guarded = [...fields, "slug", "alias", "permalink", "draft", "pinned", "encrypted", "permissionType",
  "passwordVersion", "passwordHint", "hideHomeContent", "requiredPoints"] as const;
export function editToken(row: Post) {
  return digest(JSON.stringify([row.id, ...guarded.map(key => row[key])]));
}

export function samePost(before: Post) {
  return and(eq(schema.posts.id, before.id), ...guarded.map(key => sql`${schema.posts[key]} IS ${before[key]}`));
}

export async function updateWithRevision(d1: D1Database, db: ReturnType<typeof getDb>, before: Post, changes: Update,
  reviewVersion?: string, reviewer?: number, correctionId?: number) {
  const id = before.id;
  const unchanged = and(samePost(before), correctionId ? sql`EXISTS(SELECT 1 FROM reader_marks WHERE id=${correctionId} AND post_id=${id} AND status='open' AND kind='report') AND EXISTS(SELECT 1 FROM users WHERE id=${reviewer ?? null} AND ${sql.raw(activeManager)})` : undefined, reviewVersion
    ? sql`EXISTS (SELECT 1 FROM post_reviews WHERE post_id=${id} AND version=${reviewVersion} AND state='pending'
        AND (reviewer_id IS NULL OR reviewer_id=${reviewer ?? null})
        AND EXISTS (SELECT 1 FROM users WHERE id=${reviewer ?? null} AND ${sql.raw(activeManager)}))`
    : undefined);
  const matches = db.select({ id: schema.posts.id }).from(schema.posts).where(unchanged).toSQL();
  const statements: D1PreparedStatement[] = [];
  const snapshot = fields.some(key => changes[key] !== undefined && changes[key] !== before[key]);
  if (snapshot) {
    statements.push(d1.prepare(`INSERT INTO post_revisions(post_id,title,content,description,image,cover_focus,category,tags)
      SELECT id,title,content,description,image,cover_focus,category,tags FROM posts WHERE id IN (${matches.sql})`).bind(...matches.params));
  }
  if (changes.commentEnabled !== undefined) {
    // Legacy boolean updates must not downgrade a login-only discussion to public.
    statements.push(d1.prepare(`UPDATE discussion_threads SET policy =
      CASE WHEN ? = 0 THEN 'off' WHEN policy = 'off' THEN 'public' ELSE policy END
      WHERE post_id IN (${matches.sql})`).bind(changes.commentEnabled, ...matches.params));
  }
  const write = db.update(schema.posts).set(changes).where(unchanged).toSQL();
  const writeIndex = statements.length;
  statements.push(d1.prepare(write.sql).bind(...write.params));
  if(correctionId)statements.push(d1.prepare("UPDATE reader_marks SET status='adopted' WHERE id=? AND post_id=? AND changes()=1").bind(correctionId,id));
  // Only consume the reviewed version, in the same transaction as the live change.
  if (reviewVersion) statements.push(d1.prepare(
    "DELETE FROM post_reviews WHERE post_id=? AND version=? AND changes()=1").bind(id, reviewVersion));
  const next = { ...before, ...changes };
  if (!next.draft && !next.encrypted && !next.password && next.permissionType === "public"
    && (changes.content !== undefined || changes.draft !== undefined || changes.permissionType !== undefined
      || changes.encrypted !== undefined || changes.password !== undefined)) {
    statements.push(indexPublicText(d1, id, next.content));
  }
  if (snapshot) {
    statements.push(d1.prepare(`DELETE FROM post_revisions WHERE post_id = ? AND id NOT IN
      (SELECT id FROM post_revisions WHERE post_id = ? ORDER BY id DESC LIMIT 10)`).bind(id, id));
  }
  const results = await d1.batch(statements);
  if (!results[writeIndex].meta.changes) return null;
  return db.query.posts.findFirst({ where: eq(schema.posts.id, id) });
}

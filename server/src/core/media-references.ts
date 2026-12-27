import { or, sql } from "drizzle-orm";
import type { MediaReference, MediaReport } from "../../../shared/media-references";
import type { Env } from "../types";
import { getDb } from "../db";
import { mediaMatcher, objectCandidates } from "./media-matcher";

interface Candidate {
  kind: MediaReference["kind"];
  refId: string | number;
  title: string;
  draft: number;
  source: string;
}

// D1 allows at most five SELECT terms per compound statement. Split related
// sources, retaining the same checks for publication, history and recovery.
const sourceGroups = [
  sql`WITH sources(kind, refId, title, draft, source) AS (
      SELECT 'post', id, title, draft, image || char(10) || description || char(10) || content FROM posts
      UNION ALL SELECT 'page', id, title, draft, content FROM pages
      UNION ALL SELECT 'revision', id, title, 1, image || char(10) || description || char(10) || content FROM post_revisions
      UNION ALL SELECT 'editorDraft', user_id || '-' || slot, '', 1, document FROM editor_drafts WHERE updated_at > unixepoch()-2592000
      UNION ALL SELECT 'album', id, title, draft, cover || char(10) || description FROM albums
    )`,
  sql`WITH sources(kind, refId, title, draft, source) AS (
      SELECT 'album', a.id, a.title, a.draft, p.url FROM album_photos p JOIN albums a ON a.id=p.album_id
      UNION ALL SELECT 'moment', id, '', draft, images || char(10) || video || char(10) || content FROM moments
      UNION ALL SELECT 'friend', id, name, 0, avatar FROM friends
      UNION ALL SELECT 'avatar', id, '', 0, avatar FROM users
      UNION ALL SELECT 'site', key, '', 0, value FROM site_configs
    )`,
  sql`WITH sources(kind, refId, title, draft, source) AS (
      SELECT 'comment', id, '', 0, images || char(10) || content FROM discussion_comments WHERE deleted=0
      UNION ALL SELECT 'comment', 'pending-' || id, '', 1, images || char(10) || content FROM discussion_queue
      UNION ALL SELECT 'comment', 'recovery-' || job_id, '', 1, images || char(10) || content
        FROM workbench_trash WHERE expires_at > unixepoch()
      UNION ALL SELECT 'editorDraft', 'review-' || post_id, '', 1, document FROM post_reviews
      UNION ALL SELECT 'legacyComment', id, '', 0, content FROM comments
    )`,
];

// Keep result sets below the 50 MB D1 limit, even near the 2 MB row limit.
// Never report "unused" after an incomplete scan. Leave room in the free
// query budget for authentication, storage checks and the actual deletion.
async function* candidates(env: Env, keys: string[]) {
  const db = getDb(env.DB);
  const page = 10;
  let reads = 0;
  for (const sources of sourceGroups) {
    for (let offset=0;;offset+=page) {
      if (++reads > 36) throw new Error("Reference scan exceeded its query budget");
      const test = or(...keys.map(key => objectCandidates(sql`source`, key)));
      const rows = await db.all<Candidate>(sql`
        ${sources} SELECT kind, refId, substr(title, 1, 96) AS title, draft, source
        FROM sources WHERE ${test} ORDER BY kind, refId LIMIT ${page} OFFSET ${offset}
      `);
      yield* rows;
      if (rows.length < page) break;
    }
  }
}

// Scan once per inspection, never per library thumbnail. Use the same exact
// key test as the media reader but include drafts, hidden albums and comments.
// A reference here does not grant access to the object.
export async function mediaReferences(env: Env, requestUrl: string, key: string, page?: number): Promise<MediaReport> {
  const matches = await mediaMatcher(env, requestUrl);
  const found = new Map<string, MediaReference>();
  for await (const row of candidates(env,[key])) {
    if (!matches(row.source, key)) continue;
    const id = String(row.refId);
    found.set(row.kind + ":" + id, { kind: row.kind, id, title: row.title, draft: !!row.draft });
  }
  // A confirmation must cover the same object and set of affected records.
  // Return only a short preview. Never put bodies or configuration values in the report.
  const ids = [...found.keys()].sort();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([key, ids])));
  const revision = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
  const offset = page === undefined ? 0 : (page-1)*8;
  const totals: NonNullable<MediaReport["totals"]> = {};
  for(const {kind} of found.values()) totals[kind]=(totals[kind]??0)+1;
  return { count: ids.length, totals, examples: ids.slice(offset, offset+(page === undefined ? 25 : 8)).map(id => found.get(id)!), revision };
}

/** Batch matching uses the same sources and same URL identity test as deletion.
 * Deliberately return only the submitted keys. Never expose any draft details. */
export async function unreferenced(env: Env, requestUrl: string, keys: string[]) {
  const matches = await mediaMatcher(env, requestUrl);
  const remaining = new Set(keys);
  if (!remaining.size) return [];
  // At most three parameters per key plus two for pagination. Caller caps at 30.
  for await (const { source } of candidates(env,[...remaining])) {
    for (const key of remaining) if (matches(source, key)) remaining.delete(key);
    if (!remaining.size) break;
  }
  return [...remaining];
}

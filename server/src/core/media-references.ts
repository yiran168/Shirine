import { sql } from "drizzle-orm";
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

// One lookup per inspection, never per library thumbnail. Use the same exact
// key test as the media reader but include drafts, hidden albums and comments.
// A reference here does not grant access to the object.
export async function mediaReferences(env: Env, requestUrl: string, key: string): Promise<MediaReport> {
  const matches = await mediaMatcher(env, requestUrl);
  const rows = await getDb(env.DB).all<Candidate>(sql`
    WITH sources(kind, refId, title, draft, source) AS (
      SELECT 'post', id, title, draft, image || char(10) || description || char(10) || content FROM posts
      UNION ALL SELECT 'page', id, title, draft, content FROM pages
      UNION ALL SELECT 'revision', id, title, 1, image || char(10) || description || char(10) || content FROM post_revisions
      UNION ALL SELECT 'editorDraft', user_id || '-' || slot, '', 1, document FROM editor_drafts WHERE updated_at > unixepoch()-2592000
      UNION ALL SELECT 'album', id, title, draft, cover || char(10) || description FROM albums
      UNION ALL SELECT 'album', a.id, a.title, a.draft, p.url FROM album_photos p JOIN albums a ON a.id=p.album_id
      UNION ALL SELECT 'moment', id, '', draft, images || char(10) || content FROM moments
      UNION ALL SELECT 'friend', id, name, 0, avatar FROM friends
      UNION ALL SELECT 'avatar', id, '', 0, avatar FROM users
      UNION ALL SELECT 'site', key, '', 0, value FROM site_configs
      UNION ALL SELECT 'comment', id, '', 0, images || char(10) || content FROM discussion_comments WHERE deleted=0
      UNION ALL SELECT 'comment', 'pending-' || id, '', 1, images || char(10) || content FROM discussion_queue
      UNION ALL SELECT 'legacyComment', id, '', 0, content FROM comments
    )
    SELECT kind, refId, substr(title, 1, 96) AS title, draft, source
    FROM sources WHERE ${objectCandidates(sql`source`, key)}
  `);
  const found = new Map<string, MediaReference>();
  for (const row of rows) {
    if (!matches(row.source, key)) continue;
    const id = String(row.refId);
    found.set(row.kind + ":" + id, { kind: row.kind, id, title: row.title, draft: !!row.draft });
  }
  // A confirmation must cover the same object and set of affected records.
  // Return only a short preview. Never put bodies or configuration values in the report.
  const ids = [...found.keys()].sort();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([key, ids])));
  const revision = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
  return { count: ids.length, examples: ids.slice(0, 25).map(id => found.get(id)!), revision };
}

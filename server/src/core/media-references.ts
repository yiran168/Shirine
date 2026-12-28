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
  trashVersion: string | null;
  scheduleVersion: string | null;
  revision: string | null;
  issue: string | null;
  dueAt: number | null;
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
async function* candidates(env: Env, keys: string[], inspect = false) {
  const db = getDb(env.DB);
  const lifecycle = inspect ? sql`, t.version trashVersion, p.version scheduleVersion, p.issue,
      p.due_at dueAt, v.revision` : sql``;
  const joins = inspect ? sql`
      LEFT JOIN content_trash t ON t.kind=s.kind AND t.target_id=s.refId
      LEFT JOIN publication_schedule p ON p.kind=s.kind AND p.target_id=s.refId
      LEFT JOIN draft_versions v ON v.kind=s.kind AND v.target_id=s.refId` : sql``;
  const page = 10;
  let reads = 0;
  for (const sources of sourceGroups) {
    for (let offset=0;;offset+=page) {
      if (++reads > 36) throw new Error("Reference scan exceeded its query budget");
      const test = or(...keys.map(key => objectCandidates(sql`source`, key)));
      const rows = await db.all<Candidate>(sql`
        ${sources} SELECT s.kind, s.refId, substr(s.title, 1, 96) AS title, s.draft, s.source ${lifecycle}
        FROM sources s ${joins} WHERE ${test} ORDER BY s.kind, s.refId LIMIT ${page} OFFSET ${offset}
      `);
      yield* rows;
      if (rows.length < page) break;
    }
  }
}

// Scan once per inspection, never per library thumbnail. Use the same exact
// key test as the media reader but include drafts, hidden albums and comments.
// A reference here does not grant access to the object.
export async function inspectMedia(env: Env, requestUrl: string, key: string, page?: number) {
  const matches = await mediaMatcher(env, requestUrl);
  const found = new Map<string, { ref: MediaReference; versions: (string | null)[] }>();
  const jobs: [string, number, string][] = [];
  for await (const row of candidates(env, [key], true)) {
    if (!matches(row.source, key)) continue;
    const id = String(row.refId);
    const ref: MediaReference = { kind: row.kind, id, title: row.title, draft: !!row.draft };
    if (row.trashVersion !== null) ref.state = "trash";
    else if (row.dueAt !== null) {
      ref.state = row.issue ? "paused" : "scheduled";
      ref.dueAt = row.dueAt;
    }
    const identity = row.kind + ":" + id;
    if (!found.has(identity) && ref.state === "scheduled" && row.scheduleVersion !== null)
      jobs.push([row.kind, Number(id), row.scheduleVersion]);
    found.set(identity, { ref, versions: [row.trashVersion, row.scheduleVersion, row.revision, row.issue] });
  }
  // A confirmation must cover the same object and set of affected records.
  // Return only a short preview. Never put bodies or configuration values in the report.
  const ids = [...found.keys()].sort();
  const impact = ids.map(id => found.get(id)!);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([key, impact])));
  const revision = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
  const offset = page === undefined ? 0 : (page - 1) * 8;
  const totals: NonNullable<MediaReport["totals"]> = {};
  for (const { ref } of impact) totals[ref.kind] = (totals[ref.kind] ?? 0) + 1;
  const report: MediaReport = {
    count: ids.length,
    ...(jobs.length ? { scheduled: jobs.length } : {}),
    totals,
    examples: impact.slice(offset, offset + (page === undefined ? 25 : 8)).map(item => item.ref),
    revision,
  };
  // A schedule can publish between inspection and deletion. Match all selected
  // versions in one statement before touching storage. Never expose job versions.
  async function pauseSchedules() {
    if (!jobs.length) return true;
    const result = await env.DB.prepare(
      `WITH selected(kind,target_id,version) AS (
        SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]') FROM json_each(?)
      ), ready AS MATERIALIZED (
        SELECT p.kind,p.target_id FROM selected s JOIN publication_schedule p USING(kind,target_id,version)
        WHERE p.issue=''
      )
      UPDATE publication_schedule SET issue='media',version=lower(hex(randomblob(16)))
      WHERE (SELECT count(*) FROM ready)=? AND (kind,target_id) IN (SELECT kind,target_id FROM ready)`,
    ).bind(JSON.stringify(jobs), jobs.length).run();
    return result.meta.changes === jobs.length;
  }
  return { report, pauseSchedules };
}

export async function mediaReferences(env: Env, requestUrl: string, key: string, page?: number): Promise<MediaReport> {
  return (await inspectMedia(env, requestUrl, key, page)).report;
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

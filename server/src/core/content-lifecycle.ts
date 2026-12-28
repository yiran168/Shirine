import { sql, type SQLWrapper } from "drizzle-orm";
import type { Context } from "hono";
import type { Env, Variables } from "../types";
import { journalStatement } from "./journal";
import { indexPublicText } from "./post-search";
import { openAccessSql } from "./content-policy";
import { storedPublication } from "./publication-document";
import { publicationBlockers } from "../../../shared/publication-check";

export const tables = { post: "posts", album: "albums", moment: "moments", page: "pages" } as const;
export type Kind = keyof typeof tables;
export const contentKind = (name: string): name is Kind => Object.hasOwn(tables, name);
export const retention = 30 * 86400;
export const activeEditor =
  "status='active' AND (role='superadmin' OR (role='admin' AND workspace_access IN ('edit','manage')))";

// Public reads continue to use the indexed draft gate. Exclude tombstones from
// staff queries too. The database rejects edits racing a trash operation.
export function live(kind: Kind, id: SQLWrapper) {
  return sql`NOT EXISTS(SELECT 1 FROM content_trash tr WHERE tr.kind=${kind} AND tr.target_id=${id})`;
}

// Every comment source is a canonical "kind:id" key. Split the key on the
// input side, so lookups use the existing (kind,target_id) primary key.
export function liveThreadFor(key: "c.thread_key" | "q.thread_key" | "thread_key" | "key" = "c.thread_key") {
  return `NOT EXISTS(SELECT 1 FROM content_trash tr
    WHERE tr.kind=substr(${key},1,instr(${key},':')-1)
      AND tr.target_id=cast(substr(${key},instr(${key},':')+1) AS integer))`;
}

export const activeReview =
  "NOT EXISTS(SELECT 1 FROM content_trash tr WHERE tr.kind='post' AND tr.target_id=post_id)";
export const activeAutosave =
  "NOT EXISTS(SELECT 1 FROM content_trash tr WHERE (tr.kind='post' AND tr.target_id=post_id) OR (tr.kind='moment' AND tr.target_id=moment_id))";

type ApiContext = Context<{ Bindings: Env; Variables: Variables }>;
// A previously public copy in trash must not veto a different live reference
// to a shared asset. It cannot grant access on its own. Private drafts,
// hidden albums and member-only documents keep the stricter rule.
const ordinaryPublic = openAccessSql();
const noDirectives = "instr(content,':::')=0";
const publicCopy = {
  post: ordinaryPublic + " AND " + noDirectives + " AND instr(description,':::')=0",
  album: ordinaryPublic + " AND hidden=0",
  page: noDirectives,
  moment: noDirectives,
};
export function mediaSource(kind: Kind, id: SQLWrapper, draft: SQLWrapper) {
  return sql`(${draft}=0 OR (
    NOT EXISTS(SELECT 1 FROM content_trash tr WHERE tr.kind=${kind} AND tr.target_id=${id} AND tr.was_public=1)
    AND NOT EXISTS(SELECT 1 FROM recovered_public_drafts rp WHERE rp.kind=${kind} AND rp.target_id=${id})
  ))`;
}
export async function moveToTrash(c: ApiContext, kind: Kind, id: number, draft: number) {
  const db = c.env.DB,
    actor = c.get("user")!.id,
    version = crypto.randomUUID();
  const anchor =
    kind === "post" || kind === "moment"
      ? "published_at=CASE WHEN draft=0 THEN coalesce(published_at,created_at) ELSE published_at END,"
      : "";
  const results = await db.batch([
    db
      .prepare(
        `UPDATE ${tables[kind]} SET ${anchor}draft=1,updated_at=unixepoch()
      WHERE id=? AND draft=? AND NOT EXISTS (SELECT 1 FROM content_trash WHERE kind=? AND target_id=?)`,
      )
      .bind(id, draft, kind, id),
    db
      .prepare(
        `INSERT INTO content_trash(kind,target_id,actor,version,was_public)
      SELECT ?,id,?,?,((?=0 OR EXISTS(SELECT 1 FROM recovered_public_drafts WHERE kind=? AND target_id=?))
        AND ${publicCopy[kind]}) FROM ${tables[kind]} WHERE id=? AND changes()=1`,
      )
      .bind(kind, actor, version, draft, kind, id, id),
    journalStatement(db, actor, kind, id, "trash", [], true),
    db.prepare("DELETE FROM publication_schedule WHERE kind=? AND target_id=? AND changes()=1").bind(kind, id),
  ]);
  return results[1].meta.changes
    ? c.json({ success: true, inTrash: true, version })
    : c.json({ success: false, error: "Content not found" }, 404);
}

// Restoring removes only the tombstone. The retained draft keeps its original
// id, comments, permissions and receipts. It never re-publishes automatically.
export async function restoreDraft(db: D1Database, kind: Kind, id: number, actor: number, version: string) {
  const [, result] = await db.batch([
    // A recovered public document remains invisible and cannot grant access.
    // Its unchanged media must not block an independent live reference either.
    db
      .prepare(
        `INSERT OR IGNORE INTO recovered_public_drafts(kind,target_id)
      SELECT kind,target_id FROM content_trash WHERE kind=? AND target_id=? AND version=?
        AND removed_at>unixepoch()-? AND was_public=1`,
      )
      .bind(kind, id, version, retention),
    db
      .prepare("DELETE FROM content_trash WHERE kind=? AND target_id=? AND version=? AND removed_at>unixepoch()-?")
      .bind(kind, id, version, retention),
    journalStatement(db, actor, kind, id, "restore", [], true),
  ]);
  return !!result.meta.changes;
}

export async function expireTrash(db: D1Database) {
  return db.batch([
    ...Object.entries(tables).map(([kind, table]) =>
      db
        .prepare(
          `DELETE FROM ${table} WHERE draft=1 AND id IN
      (SELECT target_id FROM content_trash WHERE kind=? AND removed_at<=unixepoch()-? ORDER BY removed_at LIMIT 10)`,
        )
        .bind(kind, retention),
    ),
    db.prepare(
      "DELETE FROM change_journal WHERE id IN (SELECT id FROM change_journal WHERE created_at<unixepoch()-7776000 LIMIT 500)",
    ),
  ]);
}

type Due = { kind: "post" | "moment"; id: number; version: string; actor: number | null };
export async function publishDue(db: D1Database, now = Math.floor(Date.now() / 1000)) {
  const { results } = await db
    .prepare(
      `SELECT kind,target_id id,version,actor FROM publication_schedule
    WHERE issue='' AND due_at<=? ORDER BY due_at,kind,target_id LIMIT 8`,
    )
    .bind(now)
    .all<Due>();
  let published = 0,
    failed = 0;
  for (const { kind, id, version, actor } of results) {
    // A changed draft, cancellation, lost access or second invocation cannot
    // publish the old selection. The DB trigger consumes the job on success.
    const table = tables[kind];
    try {
      const saved = await storedPublication(db, kind, id);
      const issue = saved?.doc.invalidAttachments ? "attachments" : "blocked";
      const block = db
        .prepare("UPDATE publication_schedule SET issue=? WHERE kind=? AND target_id=? AND version=? AND issue=''")
        .bind(issue, kind, id, version);
      if (!saved || publicationBlockers(saved.doc).length) {
        failed += (await block.run()).meta.changes;
        continue;
      }
      const text = kind === "post" ? saved.doc.content : null;
      const [write, , problem] = await db.batch([
        db
          .prepare(
            `UPDATE ${table} SET draft=0, updated_at=?, created_at=CASE WHEN published_at IS NULL THEN ? ELSE created_at END,
          published_at=coalesce(published_at,?) WHERE id=? AND draft=1 AND length(trim(content))>0
          AND EXISTS(SELECT 1 FROM publication_schedule s JOIN users u ON u.id=s.actor
            WHERE s.kind=? AND s.target_id=? AND s.version=? AND s.issue='' AND s.due_at<=? AND ${activeEditor})
          AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind=? AND target_id=?)`,
          )
          .bind(now, now, now, id, kind, id, version, now, kind, id),
        journalStatement(db, actor, kind, id, "publish", [{ key: "draft", before: 1, after: 0 }], true),
        block,
        ...(text ? [indexPublicText(db, id, text)] : []),
      ]);
      published += write.meta.changes;
      failed += problem.meta.changes;
    } catch {
      failed++;
      await db
        .prepare(
          "UPDATE publication_schedule SET issue='failed' WHERE kind=? AND target_id=? AND version=? AND issue=''",
        )
        .bind(kind, id, version)
        .run()
        .catch(() => {});
    }
  }
  return { published, failed };
}

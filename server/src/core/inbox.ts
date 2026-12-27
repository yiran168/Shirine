import { liveThreadFor } from "./content-lifecycle";

const active=liveThreadFor();
export const reviewMode = "COALESCE((SELECT mode FROM discussion_review WHERE id=1),'direct')";
export const replied = `EXISTS (SELECT 1 FROM discussion_comments response
  JOIN users staff ON staff.id=response.user_id
  WHERE response.parent_id=c.id AND response.thread_key=c.thread_key AND response.deleted=0
  AND staff.role IN ('admin','superadmin'))`;
export const unanswered = `c.deleted=0 AND COALESCE(u.role,'guest') NOT IN ('admin','superadmin')
  AND NOT EXISTS (SELECT 1 FROM discussion_handled WHERE comment_id=c.id) AND NOT ${replied}`;

export const inboxStats = `SELECT ${reviewMode} AS mode,
  (SELECT count(*) FROM discussion_queue c WHERE ${active}) pending,
  (SELECT count(*) FROM discussion_comments c LEFT JOIN users u ON u.id=c.user_id WHERE ${unanswered} AND ${active}) unanswered,
  (SELECT count(*) FROM discussion_comments c WHERE deleted=0 AND ${active}) published,
  (SELECT count(*) FROM discussion_comments c WHERE deleted=0 AND pinned=1 AND ${active}) pinned,
  (SELECT count(*) FROM discussion_mutes m JOIN users u ON m.user_id=u.id WHERE u.role='user' AND m.until_at>unixepoch()) muted`;

// A queue entry never participates in public comment reads, joins, counts, replies, likes or media grants.
export function commentInsert(
  db: D1Database, key: string, user: {id: number; role: string} | undefined,
  parent: number | null, content: string, images: string, queue: boolean,
) {
  const staff = user?.role === "admin" || user?.role === "superadmin";
  const check = staff ? "0" : user ? reviewMode + "='all'" : reviewMode + " IN ('all','guests')";
  // New guests use the empty default and a localized label. Keep historical
  // guest names intact, and resolve all signed-in authors from their account.
  return db.prepare(`INSERT INTO ${queue ? "discussion_queue" : "discussion_comments"}(thread_key,user_id,parent_id,content,images)
    SELECT ?,?,?,?,? WHERE ${queue ? "" : "NOT"} (${check})
      AND EXISTS(SELECT 1 FROM discussion_threads WHERE key=? AND ${liveThreadFor("key")} AND policy!='off'  AND (policy!='login_required' OR ?=1))
      AND (? IS NULL OR EXISTS(SELECT 1 FROM discussion_comments WHERE id=? AND thread_key=? AND deleted=0))
      AND NOT EXISTS(SELECT 1 FROM discussion_mutes WHERE user_id=? AND until_at>unixepoch())`)
    .bind(key, user?.id ?? null, parent, content, images, key, user ? 1 : 0, parent, parent, key,
      staff ? null : user?.id ?? null);
}

export function removeComments(db: D1Database, ids: number[], owner?: { userId: number; key: string }) {
  const places = ids.map(() => "?").join(",");
  // Clear dependent metadata only for the rows we actually own. Execute these
  // statements in the same atomic batch as the write that erases the author.
  const scope = owner ? " AND user_id=? AND thread_key=?" : "";
  const bind = owner ? [...ids, owner.userId, owner.key] : ids;
  const removed = `SELECT id FROM discussion_comments WHERE id IN (${places}) AND deleted=1`;
  // Once deleted there is no author to compare. Only tombstones may be cleaned.
  return [
    db.prepare(`UPDATE discussion_comments SET deleted=1,content='',images='[]',pinned=0,user_id=NULL,guest_name=''
      WHERE id IN (${places}) AND deleted=0 AND ${liveThreadFor("thread_key")}${scope}`).bind(...bind),
    db.prepare(`DELETE FROM discussion_likes WHERE comment_id IN (${removed})`).bind(...ids),
    db.prepare(`DELETE FROM discussion_handled WHERE comment_id IN (${removed})`).bind(...ids),
  ];
}

export function moderateBatch(db: D1Database, action: string, ids: number[]) {
  const places = ids.map(() => "?").join(",");
  const valid = `c.id IN (${places}) AND c.deleted=0 AND ${active}`;
  const closeReview = () => db.prepare(`UPDATE workbench_jobs SET state='canceled',reason='stale',
      finished_at=unixepoch(),payload='',stamp=NULL
    WHERE kind='queue' AND target_id IN (${places}) AND state IN ('running','ready')
      AND NOT EXISTS(SELECT 1 FROM discussion_queue q WHERE q.id=workbench_jobs.target_id)`).bind(...ids);
  switch (action) {
    case "handled":
      return [db.prepare(`INSERT OR IGNORE INTO discussion_handled(comment_id)
        SELECT c.id FROM discussion_comments c LEFT JOIN users u ON u.id=c.user_id
        WHERE ${valid} AND ${unanswered}`).bind(...ids)];
    case "reopen":
      return [db.prepare(`DELETE FROM discussion_handled WHERE comment_id IN (SELECT c.id FROM discussion_comments c WHERE ${valid})`).bind(...ids)];
    case "remove":
      return removeComments(db, ids);
    case "reject":
      return [db.prepare(`DELETE FROM discussion_queue WHERE id IN (${places}) AND ${liveThreadFor("thread_key")}`).bind(...ids),closeReview()];
    case "approve": {
      // Re-evaluate current thread policy and parent at approval. Blocked entries stay available for review.
      // Use one timestamp for both statements even if a mute expires during the batch.
      const now = Math.floor(Date.now() / 1000);
      const eligible = `SELECT q.id FROM discussion_queue q JOIN discussion_threads t ON t.key=q.thread_key
        WHERE q.id IN (${places}) AND ${liveThreadFor("q.thread_key")} AND t.policy!='off' AND (t.policy!='login_required' OR q.user_id IS NOT NULL)
        AND (q.parent_id IS NULL OR EXISTS(SELECT 1 FROM discussion_comments p WHERE p.id=q.parent_id AND p.thread_key=q.thread_key AND p.deleted=0))
        AND (q.user_id IS NULL OR EXISTS(SELECT 1 FROM users u WHERE u.id=q.user_id AND u.status='active'
          AND NOT EXISTS(SELECT 1 FROM discussion_mutes m WHERE m.user_id=u.id AND m.until_at>?)))`;
      return [
        db.prepare(`INSERT INTO discussion_comments(thread_key,user_id,guest_name,parent_id,content,images)
          SELECT thread_key,user_id,guest_name,parent_id,content,images FROM discussion_queue WHERE id IN (${eligible}) ORDER BY id`).bind(...ids, now),
        // The batch holds the write lock. Pair the consecutive IDs allocated by
        // the ordered INSERT with their queue IDs before removing the queue rows.
        // A message already marked read must stay read after moderation.
        db.prepare(`INSERT INTO discussion_approvals(comment_id,queue_id)
          SELECT (SELECT max(id) FROM discussion_comments) - row_number() OVER (ORDER BY id DESC) + 1, id
          FROM discussion_queue WHERE id IN (${eligible})`).bind(...ids, now),
        db.prepare(`DELETE FROM discussion_queue WHERE id IN (${eligible})`).bind(...ids, now),
        closeReview(),
      ];
    }
    default: return null;
  }
}

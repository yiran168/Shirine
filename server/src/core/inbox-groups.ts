import { liveThreadFor } from "./content-lifecycle";
import { momentSummary } from "../../../shared/content-summary";
import { adviceJoin } from "./queue-review";
import { replied, unanswered } from "./inbox";

export const threadKey = /^(?:post|moment|album):[1-9]\d{0,9}$/;
export const inboxViews = ["all","unanswered","handled","answered","pending","published","pinned","deleted"];
export const inboxKinds = ["all","post","moment","album"];

export function inboxFilter(view:string, kind:string, search:string, thread = "", focus = "") {
  const where: string[] = [liveThreadFor()];
  const params: Array<number|string> = [];
  if (thread) { where.push("c.thread_key=?"); params.push(thread); }
  if (focus === "unread") where.push(isUnread(view === "pending"));
  if (focus === "flagged") where.push("suggestion.action='remove'");
  if (view === "unanswered") where.push(unanswered);
  if (view === "handled") where.push("c.deleted=0 AND h.comment_id IS NOT NULL");
  if (view === "answered") where.push("c.deleted=0 AND " + replied);
  if (view === "published") where.push("c.deleted=0");
  if (view === "pinned") where.push("c.deleted=0 AND c.pinned=1");
  if (view === "deleted") where.push("c.deleted=1");
  if (kind !== "all") { where.push("c.thread_key LIKE ?"); params.push(kind + ":%"); }
  if (search) {
    where.push(`instr(lower(c.content || char(10) || coalesce(u.nickname,'') || char(10) || coalesce(u.username,c.guest_name)
      || char(10) || coalesce(post.title,album.title,substr(moment.content,1,96),'') || char(10) || c.thread_key),lower(?))>0`);
    params.push(search);
  }
  return { where: where.length ? "WHERE " + where.join(" AND ") : "", params };
}

// Separate monotonically increasing IDs for incoming messages and moderation.
// A single per-user checkpoint covers all threads, plus one per marked thread.
// The one-time baseline avoids presenting the old archive as new on upgrade.
export function readJoins(queue:boolean) {
  return `CROSS JOIN (SELECT ? AS uid) viewer
    JOIN discussion_inbox_start start ON start.id=1
    LEFT JOIN discussion_inbox_reads overall ON overall.user_id=viewer.uid AND overall.scope='*'
    LEFT JOIN discussion_inbox_reads seen ON seen.user_id=viewer.uid AND seen.scope=c.thread_key
    ${queue ? "" : "LEFT JOIN discussion_approvals approval ON approval.comment_id=c.id"}`;
}
export function isUnread(queue:boolean) {
  const limit=(field:string)=>`max(start.${field},coalesce(overall.${field},0),coalesce(seen.${field},0))`;
  const later=queue ? "c.id>"+limit("pending")
    : `c.deleted=0 AND CASE WHEN approval.queue_id IS NULL THEN c.id>${limit("published")}
      ELSE approval.queue_id>${limit("pending")} END`;
  return `(${staffExcluded} AND ${later})`;
}

// Polling must stay cheap after a large archive has been read. Each range
// starts at the global receipt or migration floor. Approved messages retain
// their original queue ID, even if newer posts have already been marked read.
const staffExcluded = "coalesce(u.role,'guest') NOT IN ('admin','superadmin')";
const threadReceipt = `LEFT JOIN discussion_inbox_reads seen
    ON seen.user_id=limits.uid AND seen.scope=c.thread_key`;

export function inboxBadge(db:D1Database, userId:number) {
  return db.prepare(`SELECT
    (SELECT count(*) FROM discussion_comments c LEFT JOIN users u ON u.id=c.user_id
      ${threadReceipt}
      WHERE c.id>limits.published AND c.id>coalesce(seen.published,0)
        AND c.deleted=0 AND ${staffExcluded} AND ${liveThreadFor()}
        AND NOT EXISTS(SELECT 1 FROM discussion_approvals WHERE comment_id=c.id)) +
    (SELECT count(*) FROM discussion_approvals a JOIN discussion_comments c ON c.id=a.comment_id
      LEFT JOIN users u ON u.id=c.user_id ${threadReceipt}
      WHERE a.queue_id>limits.pending AND a.queue_id>coalesce(seen.pending,0)
        AND c.deleted=0 AND ${staffExcluded} AND ${liveThreadFor()}) +
    (SELECT count(*) FROM discussion_queue c LEFT JOIN users u ON u.id=c.user_id
      ${threadReceipt}
      WHERE c.id>limits.pending AND c.id>coalesce(seen.pending,0)
        AND ${staffExcluded} AND ${liveThreadFor()}) AS unread,
    coalesce((SELECT max(id) FROM discussion_comments),0) AS published,
    max(coalesce((SELECT max(id) FROM discussion_queue),0),coalesce((SELECT max(queue_id) FROM discussion_approvals),0)) AS pending,
    (SELECT count(*) FROM discussion_queue c WHERE ${liveThreadFor()}) AS waiting
    FROM (SELECT ? AS uid,max(start.published,coalesce(overall.published,0)) published,
        max(start.pending,coalesce(overall.pending,0)) pending
      FROM discussion_inbox_start start
      LEFT JOIN discussion_inbox_reads overall ON overall.user_id=? AND overall.scope='*'
      WHERE start.id=1) limits`).bind(userId,userId);
}

// Counts in the detail view must describe the selected source, not the site.
// Read and moderation remain independent even when a staff member has no write access.
export function threadCounts(db:D1Database, userId:number, target:string) {
  return db.prepare(`SELECT
    (SELECT count(*) FROM discussion_queue c WHERE c.thread_key=? AND ${liveThreadFor()}) AS pending,
    (SELECT count(*) FROM discussion_queue c LEFT JOIN users u ON u.id=c.user_id
       ${readJoins(true)} WHERE c.thread_key=? AND ${liveThreadFor()} AND ${isUnread(true)}) AS unreadQueue,
    count(*) AS published,
    coalesce(sum(${isUnread(false)}),0) AS unreadPublished,
    coalesce(sum(c.pinned=1),0) AS pinned,
    coalesce(sum(${unanswered}),0) AS unanswered
    FROM discussion_comments c LEFT JOIN users u ON u.id=c.user_id
    ${readJoins(false)} WHERE c.thread_key=? AND c.deleted=0 AND ${liveThreadFor()}`).bind(target,userId,target,userId,target);
}

export function markInboxRead(db:D1Database, userId:number, scope:string, published:number, pending:number) {
  // Limit receipts to IDs already allocated. A delayed click cannot cover a
  // future submission. Repeating a previous click cannot move either ID back.
  return db.prepare(`INSERT INTO discussion_inbox_reads(user_id,scope,published,pending)
    SELECT ?,?,min(?,coalesce((SELECT max(id) FROM discussion_comments),0)),
      min(?,max(coalesce((SELECT max(id) FROM discussion_queue),0),coalesce((SELECT max(queue_id) FROM discussion_approvals),0)))
    WHERE ?='*' OR EXISTS(SELECT 1 FROM discussion_threads WHERE key=? AND ${liveThreadFor("key")})
    ON CONFLICT(user_id,scope) DO UPDATE SET published=max(published,excluded.published),
      pending=max(pending,excluded.pending)`).bind(userId,scope,published,pending,scope,scope);
}

type Group = {
  target:string; title:string; latest:number; published:number; pending:number;
  unread:number; unreadQueue:number; lastPublished:number; lastPending:number;
  excerpt:string; name:string; flagged?:number;
};

export async function inboxGroups(db:D1Database,userId:number,view:string,kind:string,search:string,page:number,manager:boolean,focus="") {
  const size=18;
  const combined=view==="sources" || view==="unread";
  const showAdvice=manager && (combined || view==="pending");
  const params:Array<number|string>=[];
  const part=(queued:boolean) => {
    const filter=inboxFilter(combined ? queued ? "pending" : "published" : view,kind,search,"",focus);
    params.push(userId,...filter.params);
    return `SELECT c.id,c.thread_key AS target,${Number(queued)} queued,
        ${isUnread(queued)} unread,c.created_at AS created,
        ${showAdvice ? (queued ? "coalesce(suggestion.action='remove',0) AS flagged," : "0 AS flagged,") : ""}
        ${queued ? "0" : "coalesce(approval.queue_id,0)"} AS approvedFrom
      FROM ${queued ? "discussion_queue" : "discussion_comments"} c
      LEFT JOIN users u ON u.id=c.user_id
      ${view==="handled" ? "LEFT JOIN discussion_handled h ON h.comment_id=c.id" : ""}
      ${search ? sourceJoins("c.thread_key") : ""}
      ${readJoins(queued)}
      ${showAdvice && queued ? adviceJoin : ""}
      ${filter.where}`;
  };
  const records=combined ? part(false)+" UNION ALL "+part(true) : part(view==="pending");
  // Aggregate before joining large text columns. The preview for each source
  // follows the newest unread message in the unread view, while totals and
  // read checkpoints still cover the whole thread.
  const query=`WITH filtered AS (${records}), ranked AS (
      SELECT *,row_number() OVER (PARTITION BY target ORDER BY ${view==="unread" ? "unread DESC," : ""}created DESC,queued DESC,id DESC) rn FROM filtered
    ), grouped AS (
      SELECT target,max(CASE WHEN rn=1 THEN created END) AS latest,sum(1-queued) published,sum(queued) pending,
        sum(unread) unread,sum(unread*queued) unreadQueue,
        ${showAdvice ? "sum(flagged) AS flagged," : ""}
        max(CASE WHEN queued=0 THEN id ELSE 0 END) lastPublished,
        max(CASE WHEN queued=1 THEN id ELSE approvedFrom END) lastPending,
        max(CASE WHEN rn=1 AND queued=0 THEN id END) commentId,
        max(CASE WHEN rn=1 AND queued=1 THEN id END) queueId
      FROM ranked GROUP BY target ${view==="unread" ? "HAVING sum(unread)>0" : ""}
      ORDER BY sum(unread)>0 DESC,${showAdvice ? "sum(flagged)>0 DESC," : ""}latest DESC,target LIMIT ? OFFSET ?
    )
    SELECT g.target,g.latest,g.published,g.pending,g.unread,g.unreadQueue,g.lastPublished,g.lastPending,
      ${showAdvice ? "g.flagged," : ""}
      coalesce(post.title,album.title,substr(moment.content,1,96),'') title,
      coalesce(nullif(u.nickname,''),u.username,c.guest_name,q.guest_name,'') name,
      substr(coalesce(c.content,q.content,''),1,120) AS excerpt
    FROM grouped g ${sourceJoins("g.target")}
    LEFT JOIN discussion_comments c ON c.id=g.commentId
    LEFT JOIN discussion_queue q ON q.id=g.queueId
    LEFT JOIN users u ON u.id=coalesce(c.user_id,q.user_id)
    ORDER BY g.unread>0 DESC,${showAdvice ? "g.flagged>0 DESC," : ""}g.latest DESC,g.target`;
  const {results}=await db.prepare(query).bind(...params,size+1,(page-1)*size).all<Group>();
  return {page, hasMore:results.length>size, data:results.slice(0,size).map(row=>({
    ...row,title:row.target.startsWith("moment:")?momentSummary(row.title):row.title,
  }))};
}

function sourceJoins(key:string) {
  return `JOIN discussion_threads t ON t.key=${key}
    LEFT JOIN posts post ON post.id=t.post_id
    LEFT JOIN albums album ON album.id=t.album_id
    LEFT JOIN moments moment ON moment.id=t.moment_id`;
}

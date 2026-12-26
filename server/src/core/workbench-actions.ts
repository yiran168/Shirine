import { isMemberAction, isReview, isWriting, memberApplicable, recoveryTime, validAmount, workLifetime } from "../../../shared/workbench";
import { keepUndo } from "./workbench-undo";
import { publicText } from "./post-search";
import { activeCheck, actorArgs, actorCheck, changed, type Actor } from "./workbench-data";
import { memberStamp, memberWhere, record, reviewStamp, reviewTable, reviewWhere, subject, type JobRecord } from "./workbench-records";
import { parseArticle, parseMoment } from "./workbench-model";

// The first statement claims this exact state and records a fresh receipt.
// All following statements require that receipt. Even two simultaneous
// confirmations can perform the action only once, within one D1 batch.
const claim = "EXISTS (SELECT 1 FROM workbench_jobs WHERE id=? AND receipt=?)";

function memberWrite(db: D1Database, row: JobRecord, actor: Actor, receipt: string) {
  const id = row.targetId!;
  const args = [row.id, receipt];
  switch (row.action) {
    case "ban":
    case "unban":
      return [db.prepare(`UPDATE users SET status=?,session_version=session_version+1,updated_at=unixepoch()
        WHERE id=? AND role='user' AND ${claim}`).bind(row.action==="ban" ? "banned" : "active",id,...args)];
    case "mute":
      return [db.prepare(`INSERT INTO discussion_mutes(user_id,until_at)
        SELECT ?,unixepoch()+? WHERE ${claim} ON CONFLICT(user_id) DO UPDATE SET until_at=excluded.until_at`)
        .bind(id,row.amount*86400,...args)];
    case "unmute":
      return [db.prepare(`DELETE FROM discussion_mutes WHERE user_id=? AND ${claim}`).bind(id,...args)];
    case "points": {
      const key="workbench-"+row.id;
      return [
        db.prepare(`INSERT INTO point_transactions(user_id,type,amount,balance_after,target_id,idempotency_key,description,created_at)
          SELECT id,'admin_adjust',?,points+?,?,?,?,unixepoch() FROM users WHERE id=? AND role='user' AND ${claim}`)
          .bind(row.amount,row.amount,actor.id,key,"Shirine AI #"+row.id,id,...args),
        db.prepare(`UPDATE users SET points=points+?, updated_at=unixepoch() WHERE id=? AND role='user' AND ${claim}`)
          .bind(row.amount,id,...args),
      ];
    }
    default: return changed();
  }
}

function removeWrite(db: D1Database, row: JobRecord, receipt: string) {
  const args=[row.targetId,row.id,receipt];
  const table=reviewTable(row.kind);
  return [
    db.prepare(`INSERT INTO workbench_trash(job_id,thread_key,user_id,guest_name,parent_id,content,images,created_at,expires_at)
      SELECT ?,thread_key,user_id,guest_name,parent_id,content,images,created_at,unixepoch()+${recoveryTime}
      FROM ${table} WHERE id=? AND ${claim}`).bind(row.id,...args),
    row.kind==="queue"
      ? db.prepare(`DELETE FROM discussion_queue WHERE id=? AND ${claim}`).bind(...args)
      : db.prepare(`UPDATE discussion_comments SET deleted=1,content='',images='[]',user_id=NULL,guest_name=''
          WHERE id=? AND ${claim}`).bind(...args),
  ];
}

function articleWrite(db: D1Database, row: JobRecord, actor: Actor, receipt: string) {
  const article=parseArticle(JSON.parse(row.payload));
  const slug="article-"+row.id+"-"+receipt.slice(0,8);
  const draft=row.action==="draft" ? 1 : 0;
  const args=[row.id,receipt];
  return [
    db.prepare(`INSERT INTO posts(slug,title,description,content,category,tags,uid,draft,published_at,comment_enabled)
      SELECT ?,?,?,?,?,?,?,?,CASE WHEN ?=0 THEN unixepoch() END,1 WHERE ${claim}`)
      .bind(slug,article.title,article.description,article.content,article.category,JSON.stringify(article.tags),actor.id,draft,draft,...args),
    db.prepare(`INSERT INTO discussion_threads(key,policy,post_id)
      SELECT 'post:'||id,'public',id FROM posts WHERE slug=? AND ${claim}`).bind(slug,...args),
    ...(!draft ? [db.prepare(`INSERT INTO post_public_text(post_id,body)
      SELECT id,? FROM posts WHERE slug=? AND ${claim}`).bind(publicText(article.content),slug,...args)] : []),
    db.prepare(`UPDATE workbench_jobs SET target_id=(SELECT id FROM posts WHERE slug=?)
      WHERE id=? AND receipt=?`).bind(slug,...args),
  ];
}

function momentWrite(db: D1Database, row: JobRecord, actor: Actor, receipt: string) {
  const moment=parseMoment(JSON.parse(row.payload));
  const draft=row.action==="draft" ? 1 : 0;
  const args=[row.id,receipt];
  return [
    db.prepare(`INSERT INTO moments(content,category,mood,tags,uid,draft,published_at)
      SELECT ?,?,?,?,?,?,CASE WHEN ?=0 THEN unixepoch() END WHERE ${claim}`)
      .bind(moment.content,moment.category,moment.mood,JSON.stringify(moment.tags),actor.id,draft,draft,...args),
    db.prepare(`INSERT INTO discussion_threads(key,policy,moment_id)
      SELECT 'moment:'||id,'public',id FROM moments WHERE content=? AND ${claim}`).bind(moment.content,...args),
    db.prepare(`UPDATE workbench_jobs SET target_id=(SELECT id FROM moments WHERE content=?)
      WHERE id=? AND receipt=?`).bind(moment.content,...args),
  ];
}

// Record the executed delta in the same transaction, after the target write.
// Keep only the changed field. A later edit must not change this receipt.
function recordEffect(db:D1Database, row:JobRecord, receipt:string) {
  let snapshot:string;
  switch (row.kind) {
    case "member":
      if (row.action==="points") {
        snapshot=`(SELECT json_object('field','points','before',points-workbench_jobs.amount,'after',points)
          FROM users WHERE id=workbench_jobs.target_id)`;
      } else if (row.action==="ban" || row.action==="unban") {
        snapshot=`json_object('field','status','before',CASE WHEN action='ban' THEN 'active' ELSE 'banned' END,
          'after',CASE WHEN action='ban' THEN 'banned' ELSE 'active' END)`;
      } else {
        snapshot=`json_object('field','mute','before',?,
          'after',coalesce((SELECT until_at FROM discussion_mutes WHERE user_id=workbench_jobs.target_id),0))`;
      }
      break;
    case "article":
    case "moment":
      snapshot=`(SELECT json_object('field','publication',${row.kind==="article" ? "'title',title," : ""}
        'category',category,'tags',json(tags),'after',workbench_jobs.action)
        FROM ${row.kind==="article" ? "posts":"moments"} WHERE id=workbench_jobs.target_id)`;
      break;
    default: snapshot="json_object('field','moderation','before',kind,'after','trash')";
  }
  const args=row.kind==="member" && (row.action==="mute" || row.action==="unmute")
    ? [Number(JSON.parse(row.stamp!)[4])] : [];
  return db.prepare(`UPDATE workbench_jobs SET effect=${snapshot} WHERE id=? AND receipt=? AND state='done'`)
    .bind(...args,row.id,receipt);
}

export async function approve(db: D1Database, actor: Actor, id: number, asDraft=false) {
  const row=await record(db,id);
  if (row.state!=="ready" || (asDraft && !isWriting(row.kind))) return changed();
  const receipt=crypto.randomUUID();
  let condition="";
  const extra:(string|number|null)[]=[];
  let writes:D1PreparedStatement[];
  if (isWriting(row.kind)) {
    if (row.action!=="publish" && row.action!=="draft") return changed();
    if (asDraft) row.action="draft";
    if (row.kind==="moment") {
      condition=" AND NOT EXISTS(SELECT 1 FROM moments WHERE content=?)";
      extra.push(parseMoment(JSON.parse(row.payload)).content);
      writes=momentWrite(db,row,actor,receipt);
    } else writes=articleWrite(db,row,actor,receipt);
  } else if (row.kind==="member") {
    const current=await subject(db,"member",row.targetId);
    if (!current?.member || current.stamp!==row.stamp || current.member.id===actor.id ||
        !isMemberAction(row.action) || !validAmount(row.action,row.amount) ||
        !memberApplicable(current.member,row.action,row.amount)) return changed();
    condition=` AND EXISTS(SELECT 1 FROM users u WHERE u.id=? AND ${memberWhere} AND ${memberStamp}=?)`;
    extra.push(row.targetId,row.stamp);
    writes=memberWrite(db,row,actor,receipt);
  } else {
    if (!isReview(row.kind) || row.action!=="remove") return changed();
    condition=` AND EXISTS(SELECT 1 FROM ${reviewTable(row.kind)} c WHERE c.id=? AND ${reviewWhere(row.kind)} AND ${reviewStamp}=?)`;
    extra.push(row.targetId,row.stamp);
    writes=removeWrite(db,row,receipt);
  }
  const [result]=await db.batch([
    db.prepare(`UPDATE workbench_jobs SET state='done',action=?,operator_id=?,receipt=?,finished_at=unixepoch(),payload='',stamp=NULL
      WHERE id=? AND state='ready' AND created_at>unixepoch()-${workLifetime}
      AND ${actorCheck} AND ${activeCheck}${condition}`).bind(row.action,actor.id,receipt,id,...actorArgs(actor),row.version,...extra),
    ...writes,
    recordEffect(db,row,receipt),
    ...keepUndo(db,row,receipt),
  ]);
  if (!result.meta.changes) changed();
}

// Recovery and cancellation must still work with the model switched off.
// Restoring a queued comment puts it back in the queue, never on the site.
export async function restore(db: D1Database, actor: Actor, id: number) {
  const row=await record(db,id);
  if (row.state!=="done" || !isReview(row.kind) || !row.recoverable) return changed();
  const receipt=crypto.randomUUID();
  const live=row.kind==="comment";
  const allowed=live
    ? "EXISTS(SELECT 1 FROM discussion_comments WHERE id=? AND deleted=1 AND thread_key=t.thread_key)"
    : "NOT EXISTS(SELECT 1 FROM discussion_queue WHERE id=?)";
  const [result]=await db.batch([
    db.prepare(`UPDATE workbench_jobs SET state='restored',receipt=?
      WHERE id=? AND state='done' AND ${actorCheck} AND EXISTS (
        SELECT 1 FROM workbench_trash t WHERE t.job_id=? AND t.expires_at>unixepoch() AND ${allowed})`)
      .bind(receipt,id,...actorArgs(actor),id,row.targetId),
    live ? db.prepare(`UPDATE discussion_comments
          SET (user_id,guest_name,content,images)=(SELECT user_id,guest_name,content,images FROM workbench_trash WHERE job_id=?),deleted=0
          WHERE id=? AND ${claim}`).bind(id,row.targetId,id,receipt)
      : db.prepare(`INSERT INTO discussion_queue(id,thread_key,user_id,guest_name,parent_id,content,images,created_at)
          SELECT ?,thread_key,user_id,guest_name,parent_id,content,images,created_at FROM workbench_trash
          WHERE job_id=? AND ${claim}`).bind(row.targetId,id,id,receipt),
    db.prepare(`INSERT INTO workbench_reversals(job_id,operator_id) SELECT ?,? WHERE ${claim}`).bind(id,actor.id,id,receipt),
    db.prepare(`DELETE FROM workbench_trash WHERE job_id=? AND ${claim}`).bind(id,id,receipt),
  ]);
  if (!result.meta.changes) changed();
}

export async function cancel(db: D1Database, actor: Actor, id: number) {
  const result=await db.prepare(`UPDATE workbench_jobs SET state='canceled',operator_id=?,finished_at=unixepoch(),payload='',stamp=NULL
    WHERE id=? AND state IN ('running','ready') AND ${actorCheck}`).bind(actor.id,id,...actorArgs(actor)).run();
  if (!result.meta.changes) changed();
}

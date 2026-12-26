import { isMemberAction, isWriting, validAmount } from "../../../shared/workbench";
import { actorArgs, actorCheck, changed, type Actor } from "./workbench-data";
import { record, type JobRecord } from "./workbench-records";

// Insert after the original write, in the same transaction. A subsequent
// change invalidates this unique row via a trigger, even in the same second.
// Only restoring a previous mute requires storing a prior value.
export function keepUndo(db: D1Database, row: JobRecord, receipt: string): D1PreparedStatement[] {
  if (row.kind!=="member" && row.action!=="publish") return [];
  const previous=row.action==="unmute" ? Number(JSON.parse(row.stamp!)[4]) : 0;
  const column=row.kind==="member" ? "user_id" : row.kind==="article" ? "post_id" : "moment_id";
  return [db.prepare(`INSERT INTO workbench_undo(job_id,${column},previous_value,expires_at)
    SELECT id,target_id,?,min(unixepoch()+86400,CASE WHEN action='unmute' THEN ? ELSE unixepoch()+86400 END)
    FROM workbench_jobs WHERE id=? AND receipt=? AND state='done'
    ON CONFLICT(${column}) DO UPDATE SET job_id=excluded.job_id,previous_value=excluded.previous_value,
      expires_at=excluded.expires_at`).bind(previous,previous,row.id,receipt)];
}

const claimed="EXISTS(SELECT 1 FROM workbench_jobs WHERE id=? AND state='restored' AND receipt=?)";

export async function undo(db: D1Database, actor: Actor, id: number) {
  const {kind,action,targetId:target,amount,state,undoUntil}=await record(db,id);
  if (!target || state!=="done" || !undoUntil) return changed();
  const receipt=crypto.randomUUID();
  const args=[id,receipt];
  let check: string;
  let writes: D1PreparedStatement[];
  if (isWriting(kind) && action==="publish") {
    const table=kind==="article" ? "posts" : "moments";
    const column=kind==="article" ? "post_id" : "moment_id";
    check=`u.${column}=? AND EXISTS(SELECT 1 FROM ${table} WHERE id=u.${column} AND draft=0)`;
    writes=[db.prepare(`UPDATE ${table} SET draft=1,updated_at=unixepoch() WHERE id=? AND draft=0 AND ${claimed}`)
      .bind(target,...args)];
  } else if (kind==="member" && target!==actor.id && isMemberAction(action) && validAmount(action,amount)) {
    let guard="1";
    switch (action) {
      case "ban":
      case "unban":
        guard=action==="ban" ? "m.status='banned'" : "m.status='active'";
        writes=[db.prepare(`UPDATE users SET status=?,session_version=session_version+1,updated_at=unixepoch()
          WHERE id=? AND role='user' AND ${claimed}`).bind(action==="ban"?"active":"banned",target,...args)];
        break;
      case "mute":
        guard="EXISTS(SELECT 1 FROM discussion_mutes WHERE user_id=m.id AND until_at>unixepoch())";
        writes=[db.prepare(`DELETE FROM discussion_mutes WHERE user_id=? AND ${claimed}`).bind(target,...args)];
        break;
      case "unmute":
        guard="u.previous_value>unixepoch() AND NOT EXISTS(SELECT 1 FROM discussion_mutes WHERE user_id=m.id)";
        writes=[db.prepare(`INSERT INTO discussion_mutes(user_id,until_at)
          SELECT user_id,previous_value FROM workbench_undo WHERE job_id=? AND ${claimed}`).bind(id,...args)];
        break;
      case "points":
        guard=`m.points>=${Math.max(0,amount)}`;
        writes=[
          db.prepare(`INSERT INTO point_transactions(user_id,type,amount,balance_after,target_id,idempotency_key,description,created_at)
            SELECT id,'admin_adjust',?,points+?,?,?,?,unixepoch() FROM users WHERE id=? AND role='user' AND ${claimed}`)
            .bind(-amount,-amount,actor.id,"workbench-undo-"+id,"Shirine AI ↩ #"+id,target,...args),
          db.prepare(`UPDATE users SET points=points-?,updated_at=unixepoch() WHERE id=? AND role='user' AND ${claimed}`)
            .bind(amount,target,...args),
        ];
    }
    check=`u.user_id=? AND EXISTS(SELECT 1 FROM users m WHERE m.id=u.user_id AND m.role='user' AND ${guard})`;
  } else return changed();

  // Keep the original operator and completion time. A reversal is a separate
  // human decision, possible even after automatic operation has been paused.
  const [result]=await db.batch([
    db.prepare(`UPDATE workbench_jobs SET state='restored',receipt=?
      WHERE id=? AND state='done' AND kind=? AND action=? AND target_id=? AND amount=? AND ${actorCheck}
      AND EXISTS(SELECT 1 FROM workbench_undo u WHERE u.job_id=? AND u.expires_at>unixepoch() AND ${check})`)
      .bind(receipt,id,kind,action,target,amount,...actorArgs(actor),id,target),
    ...writes,
    db.prepare(`INSERT INTO workbench_reversals(job_id,operator_id) SELECT ?,? WHERE ${claimed}`).bind(id,actor.id,...args),
    db.prepare(`DELETE FROM workbench_undo WHERE job_id=? AND ${claimed}`).bind(id,...args),
  ]);
  if (!result.meta.changes) changed();
}

import {metered} from "./model-budget";
import { writingLabels } from "./workbench-labels";
import { isMemberAction, isReview, isWriting, canRunDirect, memberApplicable, validAmount,
  type WorkInput, type WorkReason } from "../../../shared/workbench";
import type { Env, UserPayload } from "../types";
import { resolveAI } from "./ai-config";
import { approve } from "./workbench-actions";
import { activeCheck, actorArgs, actorCheck, changed, context, ensureActive, expireJobs,
  priorJob, readRules, reserve, stalledAfter, WorkError, type Actor, type WorkContext } from "./workbench-data";
import { InvalidAnswer, propose } from "./workbench-model";
import { subject } from "./workbench-records";
import { reviewCandidates } from "./queue-review";
import { threadKey } from "./inbox-groups";
import type { QueueReviewStep, WorkState } from "../../../shared/workbench";

export function parseTask(body: Record<string, unknown>): WorkInput {
  const {kind,publish,prompt,targetId,action,amount}=body;
  if ((kind==="article" || kind==="moment") && typeof prompt==="string" && prompt.trim() && prompt.length<=4000 && typeof publish==="boolean")
    return {kind,prompt:prompt.trim(),publish};
  if (typeof targetId==="number" && Number.isSafeInteger(targetId) && targetId>0) {
    if (kind==="comment" || kind==="queue") return {kind,targetId};
    if (kind==="member" && typeof prompt==="string" && prompt.trim() && prompt.length<=600) {
      if (action==="suggest" && amount===0) return {kind,targetId,prompt,action,amount};
      if (isMemberAction(action) && validAmount(action,amount)) return {kind,targetId,prompt,action,amount};
    }
  }
  throw new WorkError("invalid");
}

async function settle(env: Env,id: number,reason: WorkReason,state: "failed" | "skipped"="failed") {
  await env.DB.prepare(`UPDATE workbench_jobs SET state=?,reason=?,payload='',stamp=NULL,finished_at=unixepoch()
    WHERE id=? AND state IN ('running','ready')`).bind(state,reason,id).run();
}

async function run(env: Env, actor: Actor, info: WorkContext, input: WorkInput, key: string, direct: boolean) {
  ensureActive(info);
  if (direct && (!canRunDirect(input.kind,info.policy) || (input.kind==="member" && input.action==="suggest")))
    throw new WorkError("manual",409);
  const target="targetId" in input ? input.targetId : null;
  const current=await subject(env.DB,input.kind,target);
  if (!current || (input.kind==="member" && (target===actor.id || !current.member ||
      (input.action!=="suggest" && !memberApplicable(current.member,input.action,input.amount))))) return changed();
  const service=await resolveAI(env,{},info.saved);
  const id=await reserve(env,actor,info,key,input.kind,target,direct,current.stamp);
  if (!id) return (await priorJob(env.DB,key)) ?? changed();
  try {
    const labels=isWriting(input.kind) ? await writingLabels(env.DB,input.kind) : undefined;
    const result=await metered(env,isWriting(input.kind)?"writing":"moderation",service,[input,current.comment?.content,labels],isWriting(input.kind)?9000:1800,
      chosen=>propose(chosen,input,current.comment?.content,labels),false,true);
    if (result.moment && await env.DB.prepare("SELECT 1 FROM moments WHERE content=?").bind(result.moment.content).first())
      throw new WorkError("changed",409);
    if ((result.action==="remove" && !current.comment) ||
        (isMemberAction(result.action) && (!current.member || !memberApplicable(current.member,result.action,result.amount))))
      return changed();
    const ignore=result.action==="keep" || result.action==="none";
    // A score below the configured threshold is always a human decision.
    const automatic=direct && !ignore && (!isReview(input.kind) || (result.confidence ?? 0)>=info.policy.threshold);
    const updated=await env.DB.prepare(`UPDATE workbench_jobs SET action=?,reason=?,amount=?,confidence=?,payload=?,
        state=?,automatic=?,prepared_at=unixepoch(),finished_at=CASE WHEN ?=1 THEN unixepoch() END,stamp=CASE WHEN ?=1 THEN NULL ELSE stamp END
      WHERE id=? AND state='running' AND created_at>unixepoch()-${stalledAfter} AND ${actorCheck} AND ${activeCheck}`)
      .bind(result.action,result.reason,result.amount,result.confidence,result.article || result.moment ? JSON.stringify(result.article ?? result.moment) : "",
        ignore ? "skipped" : "ready",Number(automatic || (ignore && direct)),Number(ignore),Number(ignore),id,...actorArgs(actor),
        info.policy.version).run();
    if (!updated.meta.changes) {
      await env.DB.prepare(`UPDATE workbench_jobs SET state='expired',reason='timeout',finished_at=unixepoch(),payload='',stamp=NULL
        WHERE id=? AND state='running' AND created_at<=unixepoch()-${stalledAfter}`).bind(id).run();
      await settle(env,id,"paused");
      return id;
    }
    if (automatic) await approve(env.DB,actor,id);
  } catch (err) {
    const reason=err instanceof InvalidAnswer ? "invalid" : err instanceof WorkError ? "stale"
      : err instanceof Error && ["TimeoutError","AbortError"].includes(err.name) ? "timeout" : "provider";
    await settle(env,id,reason);
  }
  return id;
}

function requestKey(user:UserPayload, requestId:unknown) {
  if (typeof requestId!=="string" || !/^[\w-]{16,80}$/.test(requestId)) throw new WorkError("invalid");
  return "manual-"+user.id+"-"+requestId;
}

// A status read never runs a task, charges the quota, or returns proposal text.
export async function progress(db:D1Database,user:UserPayload,requestId:string) {
  const task=await db.prepare(`SELECT id,state,created_at AS createdAt,prepared_at AS preparedAt,automatic AS auto
    FROM workbench_jobs WHERE request_key=? AND author_id=?`).bind(requestKey(user,requestId),user.id)
    .first<{id:number;state:WorkState;createdAt:number;preparedAt:number|null;auto:number}>();
  if (task?.state==="running" && task.createdAt<=Math.floor(Date.now()/1000)-stalledAfter) task.state="expired";
  return {task:task && {...task,auto:!!task.auto}};
}

export async function requestJob(env: Env,user: UserPayload,body: Record<string,unknown>) {
  if (typeof body.direct!=="boolean") throw new WorkError("invalid");
  const input=parseTask(body);
  const key=requestKey(user,body.requestId);
  const prior=await priorJob(env.DB,key);
  if (prior) return prior;
  const info=await context(env);
  if (info.policy.version!==body.version) return changed();
  return run(env,user,info,input,key,body.direct);
}

// One model request per step keeps provider timeouts bounded. The caller
// walks down from the original high-water mark, so newly submitted comments
// cannot join an ongoing batch. A step never grants direct execution.
export async function reviewPending(env: Env, user: UserPayload, body: Record<string,unknown>): Promise<QueueReviewStep> {
  const {target="",through,before=0,version}=body;
  if (typeof target!=="string" || (target!=="" && !threadKey.test(target)) ||
      typeof through!=="number" || !Number.isSafeInteger(through) || through<1 ||
      typeof before!=="number" || !Number.isSafeInteger(before) || before<0 || before>through ||
      typeof version!=="number" || !Number.isSafeInteger(version) || version<1 ||
      Object.keys(body).some(k=>!["target","through","before","version"].includes(k))) throw new WorkError("invalid");
  const info=await context(env);
  if (version!==info.policy.version) return changed();
  ensureActive(info);
  if (!before) await expireJobs(env.DB);
  const {results}=await reviewCandidates(env.DB,target,before ? before-1 : through,version);
  const item=results[0];
  if (!item) return {targetId:null,more:false};
  // Share the first key with the incoming hook and all managers. An
  // overlapping request can observe its result but cannot spend quota twice.
  const key=item.prior ? "queue-review-"+version+"-"+item.id+"-"+item.prior : "incoming-queue-"+item.id;
  const id=await run(env,user,info,{kind:"queue",targetId:item.id},key,false);
  const result=await env.DB.prepare("SELECT state,reason FROM workbench_jobs WHERE id=?")
    .bind(id).first<{state:WorkState;reason:WorkReason}>();
  if (!result) return changed();
  return {targetId:item.id,more:results.length>1,...result};
}

// This hook runs only for a new non-staff comment. A failure never prevents
// posting or approves a queued comment. The source cannot request other tools.
export async function reviewNewComment(env: Env,kind: "comment" | "queue",targetId: number) {
  try {
    const rules=await readRules(env.DB);
    if (!rules?.enabled || !rules.comments || !rules.owner_id || !rules.active) return;
    const info=await context(env,rules);
    if (!info.service.configured || !info.matched) return;
    if (targetId%20===0) await expireJobs(env.DB);
    await run(env,{id:rules.owner_id},info,{kind,targetId},"incoming-"+kind+"-"+targetId,true);
  } catch {
    // An inactive rule, concurrent deletion, exhausted quota or unavailable
    // service leaves normal moderation and delivery in charge.
  }
}

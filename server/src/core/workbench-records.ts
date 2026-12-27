import { liveThreadFor } from "./content-lifecycle";
import { isReview, isWriting, workLifetime, workPage, type WorkComment, type WorkDetail, type WorkJob, type WorkKind, type WorkMember } from "../../../shared/workbench";
import { momentSummary } from "../../../shared/content-summary";
import { parseArticle, parseMoment } from "./workbench-model";
import { awaitingConfirmation, currentPolicy, stalledAfter, WorkError } from "./workbench-data";

// No email address, password, avatar URL or account settings are read by
// the model. The version stamp stays on the server for the next write.
export const memberStamp = `json_array(u.session_version,u.status,u.points,u.updated_at,
  COALESCE((SELECT until_at FROM discussion_mutes WHERE user_id=u.id AND until_at>unixepoch()),0))`;
export const memberWhere = "u.role='user'";
export const reviewTable = (kind: WorkKind) => kind === "queue" ? "discussion_queue" : "discussion_comments";
export const reviewStamp = "json_array(c.thread_key,c.user_id,c.created_at,c.parent_id)";
export const reviewWhere = (kind: WorkKind) => `(c.user_id IS NULL OR EXISTS(SELECT 1 FROM users WHERE id=c.user_id AND role='user'))
  AND ${liveThreadFor()} AND length(trim(c.content))>0 ${kind === "queue" ? "" : "AND c.deleted=0 AND c.pinned=0 AND NOT EXISTS(SELECT 1 FROM discussion_handled WHERE comment_id=c.id)"}`;
const memberQuery = `SELECT u.id,COALESCE(NULLIF(u.nickname,''),u.username) name,u.points,u.status,
  COALESCE((SELECT until_at FROM discussion_mutes WHERE user_id=u.id AND until_at>unixepoch()),0) mutedUntil`;
const source = `coalesce(p.title,a.title,substr(m.content,1,94),c.thread_key)`;
const reviewColumns = `c.id,c.content,c.created_at createdAt,c.thread_key AS thread,
  COALESCE(NULLIF(u.nickname,''),u.username,c.guest_name) AS name,${source} AS source`;
const reviewJoins = ` JOIN discussion_threads t ON t.key=c.thread_key
  LEFT JOIN users u ON u.id=c.user_id LEFT JOIN posts p ON t.post_id=p.id
  LEFT JOIN albums a ON t.album_id=a.id LEFT JOIN moments m ON t.moment_id=m.id`;
type RawComment = WorkComment & { thread: string };
function cleanComment(row: RawComment): WorkComment {
  return { id:row.id, content:row.content, createdAt:row.createdAt, name:row.name,
    source:row.thread.startsWith("moment:") ? momentSummary(row.source) : row.source };
}

export async function candidates(db: D1Database, kind: WorkKind, term: string, before: number) {
  if (isWriting(kind) || term.length > 80) throw new WorkError("invalid");
  if (kind === "member") {
    const rows = await db.prepare(`${memberQuery} FROM users u WHERE ${memberWhere} AND u.id<?
      AND (instr(lower(u.username||char(10)||coalesce(u.nickname,'')), lower(?))>0 OR cast(u.id as text)=?)
      ORDER BY u.id DESC LIMIT ?`).bind(before,term,term,workPage+1).all<WorkMember>();
    return { items:rows.results.slice(0,workPage), more:rows.results.length>workPage };
  }
  const rows = await db.prepare(`SELECT ${reviewColumns} FROM ${reviewTable(kind)} c ${reviewJoins}
    WHERE c.id<? AND ${reviewWhere(kind)} AND
    (instr(lower(c.content||char(10)||${source}),lower(?))>0 OR cast(c.id as text)=?)
    ORDER BY c.id DESC LIMIT ?`).bind(before,term,term,workPage+1).all<RawComment>();
  return { items:rows.results.slice(0,workPage).map(cleanComment), more:rows.results.length>workPage };
}

export type Subject = {stamp:string | null; member?:WorkMember; comment?:WorkComment};
export async function subject(db: D1Database, kind: WorkKind, id: number | null): Promise<Subject | null> {
  if (isWriting(kind)) return {stamp:null};
  if (kind === "member") {
    const row = await db.prepare(`${memberQuery},${memberStamp} stamp FROM users u WHERE u.id=? AND ${memberWhere}`)
      .bind(id).first<WorkMember & {stamp:string}>();
    if (!row) return null;
    const {stamp,...member}=row;
    return {stamp,member};
  }
  const row = await db.prepare(`SELECT ${reviewColumns}, ${reviewStamp} stamp FROM ${reviewTable(kind)} c ${reviewJoins}
    WHERE c.id=? AND ${reviewWhere(kind)}`).bind(id).first<RawComment & {stamp:string}>();
  return row ? { stamp:row.stamp, comment:cleanComment(row) } : null;
}

export interface JobRecord extends WorkJob {
  stamp: string | null;
  payload: string;
  effect: string|null;
  version: number;
}
const jobSelect = `SELECT j.id,j.kind,j.action,j.target_id targetId,j.automatic auto,j.state,j.reason,j.confidence,
  j.amount,j.created_at createdAt,j.prepared_at preparedAt,j.finished_at finishedAt,
  COALESCE(NULLIF(a.nickname,''),a.username,'') author,COALESCE(NULLIF(b.nickname,''),b.username,'') operator,
  CASE WHEN j.kind='moment' THEN substr(coalesce(m.content,CASE WHEN json_valid(j.payload) THEN json_extract(j.payload,'$.content') END,''),1,90)
    WHEN j.kind='article' THEN COALESCE(p.title,CASE WHEN json_valid(j.payload) THEN json_extract(j.payload,'$.title') END,'')
    WHEN j.kind='member' THEN coalesce(NULLIF(u.nickname,''),u.username,'') ELSE '' END title, p.slug,
  EXISTS(SELECT 1 FROM workbench_trash t WHERE t.job_id=j.id AND expires_at>unixepoch()) AS recoverable,
  (SELECT expires_at FROM workbench_undo WHERE job_id=j.id AND expires_at>unixepoch()) undoUntil,
  coalesce(p.draft,m.draft,1)=0 published,
  j.state='ready' AND NOT ${currentPolicy} stale`;
const jobJoins = ` FROM workbench_jobs j
  LEFT JOIN users a ON j.author_id=a.id LEFT JOIN users b ON j.operator_id=b.id
  LEFT JOIN moments m ON j.kind='moment' AND j.target_id=m.id
  LEFT JOIN posts p ON j.kind='article' AND j.target_id=p.id
  LEFT JOIN users u ON j.kind='member' AND j.target_id=u.id`;
function jobView(row: WorkJob): WorkJob {
  const age=Math.floor(Date.now()/1000)-row.createdAt;
  const expired=(row.state==="ready" && age>=workLifetime) || (row.state==="running" && age>=stalledAfter);
  return { ...row, reason:expired ? "timeout" : row.reason, state:expired ? "expired" : row.state, title:expired ? "" : row.kind==="moment" ? momentSummary(row.title) : row.title, published: !!row.published, auto: !!row.auto, recoverable: !!row.recoverable, stale: !!row.stale };
}
export async function jobs(db: D1Database, view: string, before: number, kind?:WorkKind) {
  const filter = view==="running" ? ` AND j.state='running' AND j.created_at>unixepoch()-${stalledAfter}` :
    view==="ready" ? " AND " + awaitingConfirmation :
    view==="undo" ? " AND j.id IN (SELECT job_id FROM workbench_undo WHERE expires_at>unixepoch())" :
    view==="trash" ? " AND j.id IN (SELECT job_id FROM workbench_trash WHERE expires_at>unixepoch())" :
    view==="failed" ? ` AND (j.state IN ('failed','expired')
      OR (j.state='running' AND j.created_at<=unixepoch()-${stalledAfter})
      OR (j.state='ready' AND j.created_at<=unixepoch()-${workLifetime}))` : "";
  const scope=kind ? " AND j.kind=?" : "";
  const rows=await db.prepare(jobSelect + jobJoins + " WHERE j.id<?"+filter+scope+" ORDER BY j.id DESC LIMIT ?")
    .bind(before,...(kind ? [kind] : []),workPage+1).all<WorkJob>();
  return { items:rows.results.slice(0,workPage).map(jobView), more:rows.results.length>workPage };
}
export async function record(db: D1Database,id: number) {
  const row=await db.prepare(jobSelect + ",j.payload,j.stamp,j.version,j.effect"+jobJoins+" WHERE j.id=?").bind(id).first<JobRecord>();
  if (!row) throw new WorkError("missing",404);
  return row;
}
export async function detail(db: D1Database,id: number): Promise<WorkDetail> {
  const {stamp,payload,version:_,effect,...row}=await record(db,id);
  const result: WorkDetail={job:jobView(row)};
  if (result.job.state==="expired") return result;
  if (row.kind==="moment" && row.state==="ready") result.moment=parseMoment(JSON.parse(payload));
  if (row.kind==="article" && row.state==="ready") result.article=parseArticle(JSON.parse(payload));
  if (isWriting(row.kind) && row.targetId) {
    const table=row.kind==="moment" ? "moments" : "posts";
    const item=await db.prepare(`SELECT category,tags FROM ${table} WHERE id=?`).bind(row.targetId)
      .first<{category:string; tags:string}>();
    if (item) {
      let tags: unknown;
      try { tags=JSON.parse(item.tags); } catch { tags=[]; }
      result.taxonomy={category:item.category,tags:Array.isArray(tags)?tags.filter(t=>typeof t==="string"):[]};
    }
  }
  if (row.undoUntil && row.action==="unmute") {
    result.previousMuteUntil=await db.prepare("SELECT previous_value FROM workbench_undo WHERE job_id=?")
      .bind(id).first<number>("previous_value") ?? undefined;
  }
  if (row.state==="restored") {
    result.reversal=await db.prepare(`SELECT coalesce(nullif(u.nickname,''),u.username,'') operator,r.created_at createdAt
      FROM workbench_reversals r LEFT JOIN users u ON u.id=r.operator_id WHERE r.job_id=?`)
      .bind(id).first<NonNullable<WorkDetail["reversal"]>>() ?? undefined;
  }
  if (row.recoverable && isReview(row.kind)) {
    const removed=await db.prepare(`SELECT c.job_id AS id,c.content,c.created_at createdAt,c.thread_key AS thread,
      COALESCE(NULLIF(u.nickname,''),u.username,c.guest_name) name,${source} AS source
      FROM workbench_trash c ${reviewJoins} WHERE c.job_id=? AND expires_at>unixepoch()`).bind(id).first<RawComment>();
    if (removed) result.comment=cleanComment({...removed,id:row.targetId!});
  } else if (row.state==="ready" || row.state==="skipped" || row.kind==="member") {
    const target=await subject(db,row.kind,row.targetId);
    if (row.state==="ready" && (!target || target.stamp!==stamp)) result.job.stale=true;
    result.member=target?.member;
    result.comment=target?.comment;
  }
  if (effect && (row.state==="done" || row.state==="restored") &&
      (row.kind!=="member" || result.member) && (!isWriting(row.kind) || result.taxonomy)) {
    result.effect=JSON.parse(effect);
  }
  return result;
}

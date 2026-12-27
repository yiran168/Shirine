import { Hono } from "hono";
import { activeReview,live } from "../core/content-lifecycle";
import { and,eq } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { positiveId } from "../core/positive-id";
import { requireAdmin, requireEditor } from "../core/middleware";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { editToken, samePost, updateWithRevision } from "../core/editor";
import { reviewDocument, changedPrivateText } from "../../../shared/post-review";
import { inputTags } from "../../../shared/content-tags";
import { fitsContentRow, draftDocumentBudget, tooLarge } from "../../../shared/content-size";
import { canManage } from "../../../shared/workspace-access";
import { activeManager as manager, canAssign, canDecide, canRead, canReplace } from "../core/review-access";

export const reviewRouter = new Hono<{Bindings:Env; Variables:Variables}>();
reviewRouter.use("*", requireEditor);
const changed = {success:false, code:"REVIEW_CHANGED", error:"修订稿或线上文章已有变化，请重新核对"};
const invalid = {success:false, code:"INVALID_REVIEW", error:"请检查修订标题、正文和版本"};
const budget = authAttemptBudget(40,60,"post-reviews");
type Row = {version:string; state:"pending"|"returned"; author:string; userId:number|null;
  reviewerId:number|null; note:string; updatedAt:number; document:string; baseToken:string};
const assigned = {success:false, code:"REVIEW_ASSIGNED", error:"此修订已指定其他审核人"};
const unavailable = {success:false, code:"REVIEWER_UNAVAILABLE", error:"请选择可用的审核人"};
// Retain the ID even if an administrator is later demoted or deleted. Never
// turn a directed review into an open one just because the account vanished.
const validChoice = `(? IS NULL OR EXISTS(SELECT 1 FROM users WHERE id=? AND ${manager}))`;
const displayName = `CASE WHEN length(trim(nickname)) BETWEEN 1 AND 64 AND instr(nickname,'@')=0
  THEN trim(nickname) ELSE '#' || id END`;
const read = (db:D1Database,id:number) => db.prepare(`SELECT r.version,r.state,
    r.user_id AS userId,r.reviewer_id AS reviewerId,coalesce(${displayName},'') AS author,r.updated_at AS updatedAt,
    r.note,r.document,r.base_token AS baseToken
  FROM post_reviews r LEFT JOIN users u ON u.id=r.user_id WHERE r.post_id=? AND ${activeReview}`).bind(id).first<Row>();

async function reviewers(db:D1Database, selected?:number|null) {
  const rows = await db.prepare(`SELECT id,${displayName} AS name,role='superadmin' AS owner
    FROM users WHERE ${manager} ORDER BY id IS ? DESC,owner DESC,name,id LIMIT 200`)
    .bind(selected ?? null).all<{id:number;name:string;owner:number}>();
  return rows.results.map(row=>({...row,owner:!!row.owner}));
}

async function choice(db:D1Database, value:unknown):Promise<number|null|undefined> {
  if (value===null) return null;
  if (typeof value!=="number" || !Number.isSafeInteger(value) || value<=0) return undefined;
  return await db.prepare(`SELECT id FROM users WHERE id=? AND ${manager}`).bind(value).first<number>("id") ?? undefined;
}

reviewRouter.get("/:id", async c => {
  const id = positiveId(c.req.param("id"));
  if (!id) return c.json(invalid,400);
  const user = c.get("user")!;
  const row = await read(c.env.DB,id);
  if (row && !canRead(row,user)) return c.json(assigned,403);
  const people = await reviewers(c.env.DB,row?.reviewerId);
  if (!row) return c.json({success:true,review:null,reviewers:people});
  const current = await getDb(c.env.DB).query.posts.findFirst({where:and(eq(schema.posts.id,id),live("post",schema.posts.id))});
  if (!current) return c.json(changed,409);
  const {userId,baseToken,document,...info} = row;
  return c.json({success:true,reviewers:people,review:{...info, mine:userId===user.id,
    canAssign:canAssign(row,user), canReplace:canReplace(row,user),canDecide:canDecide(row,user),
    stale:!!current.draft || baseToken !== await editToken(current), document:JSON.parse(document)}});
});

reviewRouter.put("/:id",budget, async c => {
  const id = positiveId(c.req.param("id"));
  const body = await c.req.json().catch(()=>null);
  const document = reviewDocument(body?.document);
  if (!id || !document || typeof body.version !== "string" || body.version.length > 40) return c.json(invalid,400);
  const serialized = JSON.stringify(document);
  if (!fitsContentRow({serialized},draftDocumentBudget)) return c.json(tooLarge,413);
  const db = getDb(c.env.DB);
  const post = await db.query.posts.findFirst({where:and(eq(schema.posts.id,id),live("post",schema.posts.id))});
  if (!post || post.draft || body.editToken !== await editToken(post)) return c.json(changed,409);
  const user = c.get("user")!;
  const previous = body.version ? await read(c.env.DB,id) : null;
  if (body.version && previous?.version!==body.version) return c.json(changed,409);
  if (previous && !canReplace(previous,user)) return c.json(assigned,403);
  const to = await choice(c.env.DB,body.reviewerId===undefined ? previous?.reviewerId ?? null : body.reviewerId);
  if (to===undefined) return c.json(unavailable,400);
  const version = crypto.randomUUID();
  const match = db.select({id:schema.posts.id}).from(schema.posts).where(samePost(post)).toSQL();
  const stmt = body.version
    ? c.env.DB.prepare(`UPDATE post_reviews SET user_id=?, reviewer_id=?, document=?, base_token=?, version=?, state='pending',
        note='', updated_at=unixepoch() WHERE version=? AND (user_id=? OR ?=1 OR (reviewer_id IS NULL AND ?=1))
          AND ${validChoice} AND post_id IN (${match.sql})`).bind(user.id,to,serialized,body.editToken,version,
            body.version,user.id,Number(user.role==="superadmin"),Number(canManage(user)),to,to,...match.params)
    : c.env.DB.prepare(`INSERT OR IGNORE INTO post_reviews(user_id,reviewer_id,document,base_token,version,state,post_id)
        SELECT ?,?,?,?,?,'pending',id FROM (${match.sql}) WHERE ${validChoice}`)
        .bind(user.id,to,serialized,body.editToken,version,...match.params,to,to);
  const result = await stmt.run();
  return result.meta.changes ? c.json({success:true,version}) : c.json(changed,409);
});

// Assigning does not overwrite the document, reset feedback or transfer authorship.
reviewRouter.post("/:id/assign",budget,async c=>{
  const id = positiveId(c.req.param("id"));
  const body = await c.req.json().catch(()=>null);
  if (!id || !body?.version || typeof body.version!=="string" || body.version.length>40) return c.json(invalid,400);
  const user = c.get("user")!;
  const row=await read(c.env.DB,id);
  if (!row || row.version!==body.version) return c.json(changed,409);
  if (!canAssign(row,user)) return c.json(assigned,403);
  const to=await choice(c.env.DB,body.reviewerId);
  if (to===undefined || to===row.reviewerId) return c.json(unavailable,400);
  const version=crypto.randomUUID();
  const result=await c.env.DB.prepare(`UPDATE post_reviews SET reviewer_id=?,version=?,updated_at=unixepoch()
    WHERE ${activeReview} AND post_id=? AND version=? AND (user_id=? OR ?=1) AND ${validChoice}`)
    .bind(to,version,id,body.version,user.id,Number(user.role==="superadmin"),to,to).run();
  return result.meta.changes ? c.json({success:true,version}) : c.json(changed,409);
});

reviewRouter.post("/:id/return",requireAdmin,budget, async c => {
  const id = positiveId(c.req.param("id"));
  const body = await c.req.json().catch(()=>null);
  if (!id || !body?.version || typeof body.version!=="string" ||
      typeof body.note !== "string" || !body.note.trim() || body.note.length>360) return c.json(invalid,400);
  const user=c.get("user")!;
  const row=await read(c.env.DB,id);
  if (!row || row.version!==body.version) return c.json(changed,409);
  if (!canDecide(row,user)) return c.json(assigned,403);
  const result = await c.env.DB.prepare(`UPDATE post_reviews SET state='returned',note=?,version=?,updated_at=unixepoch()
    WHERE ${activeReview} AND post_id=? AND version=? AND state='pending' AND (reviewer_id IS NULL OR reviewer_id=?)
    AND EXISTS(SELECT 1 FROM users WHERE id=? AND ${manager})`)
    .bind(body.note.trim(),crypto.randomUUID(),id,body.version,user.id,user.id).run();
  return result.meta.changes ? c.json({success:true}) : c.json(changed,409);
});

reviewRouter.delete("/:id",budget,async c => {
  const id = positiveId(c.req.param("id"));
  const version = c.req.query("version");
  if (!id || !version || version.length>40) return c.json(invalid,400);
  const user = c.get("user")!;
  const result = await c.env.DB.prepare(`DELETE FROM post_reviews WHERE ${activeReview} AND post_id=? AND version=?
    AND (user_id=? OR ?=1 OR (reviewer_id IS NULL AND ?=1))`)
    .bind(id,version,user.id,Number(user.role==="superadmin"),Number(canManage(user))).run();
  return result.meta.changes ? c.json({success:true}) : c.json(changed,409);
});

reviewRouter.post("/:id/approve",requireAdmin,budget,async c => {
  const id = positiveId(c.req.param("id"));
  if (!id) return c.json(invalid,400);
  const body = await c.req.json().catch(()=>null);
  const db = getDb(c.env.DB);
  const row = await read(c.env.DB,id);
  if (!row || row.state !== "pending" || row.version !== body?.version) return c.json(changed,409);
  if (!canDecide(row,c.get("user")!)) return c.json(assigned,403);
  const current = await db.query.posts.findFirst({where:and(eq(schema.posts.id,id),live("post",schema.posts.id))});
  if (!current || current.draft || row.baseToken !== body.editToken ||
      row.baseToken !== await editToken(current)) return c.json(changed,409);
  const doc = reviewDocument(JSON.parse(row.document));
  if (!doc) return c.json(invalid,400);
  if (body.confirmPrivacy !== true && (changedPrivateText(current.content,doc.content) ||
    changedPrivateText(current.description,doc.description)))
    return c.json({success:false,code:"PRIVACY_CHECK",error:"请先核对登录可见内容的更改"},409);
  const changes = {...doc, tags:JSON.stringify(inputTags(doc.tags)), updatedAt:new Date()};
  if (!fitsContentRow({...current,...changes})) return c.json(tooLarge,413);
  const updated = await updateWithRevision(c.env.DB,db,current,changes,row.version,c.get("user")!.id);
  return updated ? c.json({success:true}) : c.json(changed,409);
});

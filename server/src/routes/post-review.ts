import { Hono } from "hono";
import { eq } from "drizzle-orm";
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

export const reviewRouter = new Hono<{Bindings:Env; Variables:Variables}>();
reviewRouter.use("*", requireEditor);
const changed = {success:false, code:"REVIEW_CHANGED", error:"修订稿或线上文章已有变化，请重新核对"};
const invalid = {success:false, code:"INVALID_REVIEW", error:"请检查修订标题、正文和版本"};
const budget = authAttemptBudget(40,60,"post-reviews");
type Row = {version:string; state:"pending"|"returned"; author:string; userId:number|null;
  note:string; updatedAt:number; document:string; baseToken:string};
const read = (db:D1Database,id:number) => db.prepare(`SELECT r.version,r.state,
    r.user_id AS userId,coalesce(nullif(u.nickname,''),u.username,'') AS author,r.updated_at AS updatedAt,
    r.note,r.document,r.base_token AS baseToken
  FROM post_reviews r LEFT JOIN users u ON u.id=r.user_id WHERE r.post_id=?`).bind(id).first<Row>();

reviewRouter.get("/:id", async c => {
  const id = positiveId(c.req.param("id"));
  if (!id) return c.json(invalid,400);
  const row = await read(c.env.DB,id);
  if (!row) return c.json({success:true,review:null});
  const current = await getDb(c.env.DB).query.posts.findFirst({where:eq(schema.posts.id,id)});
  if (!current) return c.json(changed,409);
  const {userId,baseToken,document,...info} = row;
  return c.json({success:true,review:{...info, mine:userId===c.get("user")!.id,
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
  const post = await db.query.posts.findFirst({where:eq(schema.posts.id,id)});
  if (!post || post.draft || body.editToken !== await editToken(post)) return c.json(changed,409);
  const user = c.get("user")!;
  const version = crypto.randomUUID();
  const match = db.select({id:schema.posts.id}).from(schema.posts).where(samePost(post)).toSQL();
  // One open proposal per post. Never overwrite another editor's pending submission.
  const stmt = body.version
    ? c.env.DB.prepare(`UPDATE post_reviews SET user_id=?, document=?, base_token=?, version=?, state='pending',
        note='', updated_at=unixepoch() WHERE version=? AND (user_id=? OR ?=1)
          AND post_id IN (${match.sql})`).bind(user.id,serialized,body.editToken,version,body.version,user.id,
            canManage(user)?1:0,...match.params)
    : c.env.DB.prepare(`INSERT OR IGNORE INTO post_reviews(user_id,document,base_token,version,state,post_id)
        SELECT ?,?,?,?,'pending',id FROM (${match.sql})`).bind(user.id,serialized,body.editToken,version,...match.params);
  const result = await stmt.run();
  return result.meta.changes ? c.json({success:true,version}) : c.json(changed,409);
});

reviewRouter.post("/:id/return",requireAdmin,budget, async c => {
  const id = positiveId(c.req.param("id"));
  const body = await c.req.json().catch(()=>null);
  if (!id || !body?.version || typeof body.version!=="string" ||
      typeof body.note !== "string" || !body.note.trim() || body.note.length>360) return c.json(invalid,400);
  const result = await c.env.DB.prepare(`UPDATE post_reviews SET state='returned',note=?,version=?,updated_at=unixepoch()
    WHERE post_id=? AND version=? AND state='pending'`).bind(body.note.trim(),crypto.randomUUID(),id,body.version).run();
  return result.meta.changes ? c.json({success:true}) : c.json(changed,409);
});

reviewRouter.delete("/:id",budget,async c => {
  const id = positiveId(c.req.param("id"));
  const version = c.req.query("version");
  if (!id || !version || version.length>40) return c.json(invalid,400);
  const user = c.get("user")!;
  const result = await c.env.DB.prepare("DELETE FROM post_reviews WHERE post_id=? AND version=? AND (user_id=? OR ?=1)")
    .bind(id,version,user.id,canManage(user)?1:0).run();
  return result.meta.changes ? c.json({success:true}) : c.json(changed,409);
});

reviewRouter.post("/:id/approve",requireAdmin,budget,async c => {
  const id = positiveId(c.req.param("id"));
  if (!id) return c.json(invalid,400);
  const body = await c.req.json().catch(()=>null);
  const db = getDb(c.env.DB);
  const row = await read(c.env.DB,id);
  if (!row || row.state !== "pending" || row.version !== body?.version) return c.json(changed,409);
  const current = await db.query.posts.findFirst({where:eq(schema.posts.id,id)});
  if (!current || current.draft || row.baseToken !== body.editToken ||
      row.baseToken !== await editToken(current)) return c.json(changed,409);
  const doc = reviewDocument(JSON.parse(row.document));
  if (!doc) return c.json(invalid,400);
  if (body.confirmPrivacy !== true && (changedPrivateText(current.content,doc.content) ||
    changedPrivateText(current.description,doc.description)))
    return c.json({success:false,code:"PRIVACY_CHECK",error:"请先核对登录可见内容的更改"},409);
  const changes = {...doc, tags:JSON.stringify(inputTags(doc.tags)), updatedAt:new Date()};
  if (!fitsContentRow({...current,...changes})) return c.json(tooLarge,413);
  const updated = await updateWithRevision(c.env.DB,db,current,changes,row.version);
  return updated ? c.json({success:true}) : c.json(changed,409);
});

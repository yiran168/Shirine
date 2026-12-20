import { inBackground } from "../core/background";
import { notifyStaff } from "../core/notifications";
import { Hono } from "hono";
import { and, eq, ne, desc, asc } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { positiveId } from "../core/positive-id";
import { requireAdmin, requireAuth } from "../core/middleware";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { canManage } from "../../../shared/workspace-access";
import type { FriendDto } from "../types/dto";

export const friendsRouter = new Hono<{ Bindings: Env; Variables: Variables }>();
type Friend = typeof schema.friends.$inferSelect;
const { friends } = schema;
const throttle = authAttemptBudget(10, 600, "friend-application");
const invalid = { success: false, error: "请检查名称、网址、头像和描述" };
const duplicate = { success: false, code: "DUPLICATE_FRIEND", error: "该网址已存在，请检查已有申请" };
const stale = { success: false, code: "FRIEND_CHANGED", error: "申请状态已更改，请重新加载" };

function isValidHttpUrl(urlStr: string): boolean {
  if (!/^https?:\/\//i.test(urlStr) || /[\\\s\x00-\x1f]/.test(urlStr)) return false;
  try {
    const u = new URL(urlStr);
    return !!u.hostname && !u.username && !u.password;
  } catch { return false; }
}
function fields(body: any, admin = false) {
  if (!body || typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 64 ||
    typeof body.url !== "string" || body.url.length > 2048 || !isValidHttpUrl(body.url.trim()) ||
    typeof body.avatar !== "string" || body.avatar.length > 2048 ||
    (body.desc !== undefined && (typeof body.desc !== "string" || body.desc.length > 500))) return null;
  const avatar = body.avatar.trim();
  const local = /^\/(?:api\/(?:upload\/)?blob\/|assets\/avatars\/)/.test(avatar) && !/[\\\s]/.test(avatar);
  if (!isValidHttpUrl(avatar) && !(admin && local)) return null;
  const parsed = new URL(body.url.trim());
  if (!admin) parsed.hash = "";
  return { name: body.name.trim(), avatar, url: parsed.href, desc: body.desc?.trim() || "" };
}
const uniqueness = (error: unknown) => /UNIQUE constraint failed: friends\.url/i.test(String((error as any)?.cause || error));
async function exists(env: Env, url: string, except = 0) {
  // Earlier releases sometimes stored URLs without the final slash.
  return !!await env.DB.prepare("SELECT 1 FROM friends WHERE id!=? AND rtrim(url,'/')=rtrim(?,'/') LIMIT 1")
    .bind(except, url).first();
}
function dto(f: Friend, privateView = false): FriendDto {
  const approved = f.accepted === 1;
  return {
    id: f.id, name: f.name, desc: f.desc || "", avatar: f.avatar, url: f.url,
    accepted: f.accepted, status: approved ? "approved" : f.returnReason ? "returned" : "pending",
    sortOrder: f.sortOrder, createdAt: f.createdAt, updatedAt: f.updatedAt,
    ...(privateView ? { reviewVersion: f.reviewVersion, returnReason: approved ? "" : f.returnReason,
      canReturn: !!f.applicantId && !approved && !f.returnReason } : {}),
  };
}

friendsRouter.get("/", async c => {
  const staff = c.req.query("view") !== "public" && canManage(c.get("user"));
  const rows = await getDb(c.env.DB).query.friends.findMany({
    where: staff ? undefined : eq(friends.accepted,1),
    orderBy: [asc(friends.sortOrder),desc(friends.createdAt)],
  });
  return c.json({success:true, data: rows.map(f => dto(f,staff))});
});

// Legacy uid also identifies admin-created links. Only explicit application
// ownership may ever reveal a private reason or authorize a resubmission.
friendsRouter.get("/mine", requireAuth, async c => {
  const owner = c.get("user")!;
  const rows = await getDb(c.env.DB).query.friends.findMany({
    where: eq(friends.applicantId, owner.id), orderBy: [desc(friends.updatedAt),desc(friends.id)],
  });
  return c.json({success:true, userId:owner.id, data:rows.map(f => dto(f,true))});
});

friendsRouter.post("/apply", throttle, async c => {
  const body = await c.req.json().catch(() => null);
  const data = fields(body);
  if (!data) return c.json(invalid,400);
  const applicantId = c.get("user")?.id ?? null;
  if (body.owner !== undefined && body.owner !== applicantId) return c.json(stale,409);
  try {
    if (await exists(c.env,data.url)) return c.json(duplicate,409);
    const [f] = await getDb(c.env.DB).insert(friends).values({
      ...data, applicantId, accepted: 0, sortOrder: 0, uid: null,
    }).returning();
    await inBackground(c, notifyStaff(c.env,"friends",f.id));
    const record = dto(f);
    return c.json({success:true, data:record, friend:record});
  } catch (err) {
    if (uniqueness(err)) return c.json(duplicate,409);
    return c.json({success:false,error:"提交申请失败"},500);
  }
});

friendsRouter.put("/:id/resubmit", requireAuth, throttle, async c => {
  const id = positiveId(c.req.param("id"));
  const body = await c.req.json().catch(() => null);
  const data = fields(body);
  if (!id || !data || !Number.isSafeInteger(body.reviewVersion)) return c.json(invalid,400);
  const owner = c.get("user")!;
  const db = getDb(c.env.DB);
  const where = and(eq(friends.id,id),eq(friends.applicantId,owner.id),eq(friends.accepted,0),
    ne(friends.returnReason,""),eq(friends.reviewVersion,body.reviewVersion));
  try {
    if (!await db.query.friends.findFirst({where})) return c.json(stale,409);
    if (await exists(c.env,data.url,id)) return c.json(duplicate,409);
    const [f] = await db.update(friends).set({
      ...data, returnReason:"", reviewVersion: body.reviewVersion+1, updatedAt:new Date(),
    }).where(where).returning();
    if (!f) return c.json(stale,409);
    await inBackground(c, notifyStaff(c.env,"friends",id,f.reviewVersion));
    return c.json({success:true,data:dto(f,true)});
  } catch (err) {
    if (uniqueness(err)) return c.json(duplicate,409);
    return c.json({success:false,error:"重新提交失败"},500);
  }
});

friendsRouter.post("/", requireAdmin, async c => {
  const body = await c.req.json().catch(() => null);
  const data = fields(body,true);
  if (!data) return c.json(invalid,400);
  try {
    if (await exists(c.env,data.url)) return c.json(duplicate,409);
    const [f] = await getDb(c.env.DB).insert(friends).values({
      ...data, accepted: (body.accepted ?? body.status !== "pending") ? 1 : 0,
      sortOrder: parseInt(body.sortOrder) || 0, uid:c.get("user")!.id,
    }).returning();
    const record = dto(f,true);
    return c.json({success:true,data:record,friend:record});
  } catch (err) {
    if (uniqueness(err)) return c.json(duplicate,409);
    return c.json({success:false,error:"添加友链失败"},500);
  }
});

friendsRouter.put("/:id", requireAdmin, async c => {
  const id = positiveId(c.req.param("id"));
  const body = await c.req.json().catch(() => null);
  if (!id || !body || typeof body !== "object") return c.json(invalid,400);
  const db = getDb(c.env.DB);
  const old = await db.query.friends.findFirst({where:eq(friends.id,id)});
  if (!old) return c.json({success:false,error:"申请不存在"},404);
  if (body.reviewVersion !== undefined && body.reviewVersion !== old.reviewVersion) return c.json(stale,409);
  const updates: Partial<typeof friends.$inferInsert> = {
    reviewVersion: old.reviewVersion + 1, updatedAt:new Date(),
  };
  if (body.status === "returned") {
    if (old.accepted || !old.applicantId || old.returnReason || body.reviewVersion !== old.reviewVersion) return c.json(stale,409);
    if (typeof body.reason !== "string" || !body.reason.trim() || body.reason.length > 500)
      return c.json({success:false,error:"请填写 1 至 500 字的退回原因"},400);
    updates.returnReason = body.reason.trim();
  } else {
    if (body.status !== undefined && !["approved","pending"].includes(body.status)) return c.json(invalid,400);
    if (body.accepted !== undefined && ![true,false,0,1].includes(body.accepted)) return c.json(invalid,400);
    if (["name","url","avatar","desc"].some(field => field in body)) {
      const data = fields({...old,...body,desc:body.desc === undefined ? old.desc ?? "" : body.desc},true);
      if (!data) return c.json(invalid,400);
      if (data.url !== old.url && await exists(c.env,data.url,id)) return c.json(duplicate,409);
      Object.assign(updates,data);
    }
    if (body.accepted !== undefined || body.status !== undefined) {
      updates.accepted = (body.accepted ?? body.status === "approved") ? 1 : 0;
      updates.returnReason = "";
    }
    if (body.sortOrder !== undefined) updates.sortOrder = parseInt(body.sortOrder) || 0;
  }
  try {
    const [f] = await db.update(friends).set(updates)
      .where(and(eq(friends.id,id),eq(friends.reviewVersion,old.reviewVersion))).returning();
    if (!f) return c.json(stale,409);
    const record = dto(f,true);
    return c.json({success:true,data:record,friend:record});
  } catch (err) {
    if (uniqueness(err)) return c.json(duplicate,409);
    return c.json({success:false,error:"保存友链失败"},500);
  }
});

// Admin: Delete friend
friendsRouter.delete("/:id", requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid friend ID" }, 400);
    }

    const existing = await db.query.friends.findFirst({
      where: eq(schema.friends.id, id),
    });
    if (!existing) {
      return c.json({ success: false, error: "Friend link not found" }, 404);
    }

    await db.delete(schema.friends).where(eq(schema.friends.id, id));
    return c.json({ success: true, message: "Friend link deleted successfully" });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to delete friend link" }, 500);
  }
});

import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { requireAdmin, requireAuth } from "../core/middleware";
import { canManage } from "../../../shared/workspace-access";
import { readEmailConfig } from "../core/email-config";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { deliveryLog } from "../core/delivery-log";
import { positiveId } from "../core/positive-id";
import { noticeKinds } from "../../../shared/notification-message";
import { manualDelivery, readBot, validBot, writeBot } from "../core/notifications";

export const notificationsRouter = new Hono<{ Bindings: Env; Variables: Variables }>();
notificationsRouter.use("*", async (c, next) => {
  c.header("Cache-Control","private, no-store");
  await next();
});

notificationsRouter.get("/", requireAuth, async c => {
  const user = c.get("user")!;
  const row = await c.env.DB.prepare("SELECT replies,comments,friends FROM notification_preferences WHERE user_id=?")
    .bind(user.id).first<{ replies: number; comments: number; friends: number }>();
  const manager = canManage(user);
  return c.json({ success: true, userId: user.id, manager, replies: !!row?.replies,
    comments: manager && !!row?.comments, friends: manager && !!row?.friends });
});

notificationsRouter.put("/", requireAuth, async c => {
  const user = c.get("user")!;
  const data = await c.req.json().catch(() => null);
  if (!data || data.userId !== user.id || ["replies","comments","friends"].some(k => typeof data[k] !== "boolean"))
    return c.json({ success: false, error: "通知设置无效" }, 400);
  if ((data.comments || data.friends) && !canManage(user))
    return c.json({ success: false, error: "需要管理员权限" }, 403);
  if ((data.replies || data.comments || data.friends) && (!(await readEmailConfig(c.env)).notificationsEnabled ||
    !await c.env.DB.prepare("SELECT 1 FROM verified_emails v JOIN users u ON u.id=v.user_id WHERE v.user_id=? AND v.email=lower(u.email)")
      .bind(user.id).first())) return c.json({ success: false, error: "需先开启邮件通知并验证邮箱" }, 403);
  await c.env.DB.prepare(`INSERT INTO notification_preferences(user_id,replies,comments,friends) VALUES(?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET replies=excluded.replies,comments=excluded.comments,
    friends=excluded.friends,updated_at=unixepoch()`).bind(user.id, +data.replies, +data.comments, +data.friends).run();
  return c.json({ success: true });
});

notificationsRouter.get("/bot", requireAdmin, async c => {
  const { hook, secret, comments, friends } = await readBot(c.env);
  return c.json({ success: true, configured: !!hook, signed: !!secret, comments, friends });
});

notificationsRouter.put("/bot", requireAdmin, async c => {
  const data = await c.req.json().catch(() => null);
  if (!data || typeof data.comments !== "boolean" || typeof data.friends !== "boolean"
    || typeof data.hook !== "string" || typeof data.secret !== "string"
    || (data.hook && !validBot(data.hook)) || (data.secret && !/^[\w-]{8,128}$/.test(data.secret)))
    return c.json({ success: false, error: "飞书机器人设置无效" }, 400);
  const saved = await readBot(c.env);
  const hook = data.clear ? "" : data.hook || saved.hook;
  const secret = !hook || data.clearSecret ? "" : data.secret || (hook === saved.hook ? saved.secret : "");
  if ((data.comments || data.friends) && !validBot(hook)) return c.json({ success: false, error: "请填写飞书机器人地址" }, 400);
  await writeBot(c.env, { comments: data.comments, friends: data.friends, hook, secret });
  return c.json({ success: true });
});

notificationsRouter.get("/deliveries",requireAdmin,async c=>{
  const before=positiveId(c.req.query("before") ?? String(Number.MAX_SAFE_INTEGER));
  if (!before) return c.json({success:false},400);
  const [log,mail,own,bot]=await Promise.all([
    deliveryLog(c.env,c.req.query("failed")==="1",before),
    readEmailConfig(c.env),
    c.env.DB.prepare("SELECT 1 FROM verified_emails v JOIN users u ON v.user_id=u.id AND v.email=lower(u.email) WHERE u.id=?")
      .bind(c.get("user")!.id).first(),readBot(c.env),
  ]);
  return c.json({success:true,...log,email:!!(mail.notificationsEnabled && own),feishu:validBot(bot.hook)});
});

notificationsRouter.post("/deliveries/:action",requireAdmin,authAttemptBudget(6,60,"delivery"),async c=>{
  const action=c.req.param("action");
  const body=await c.req.json().catch(()=>null);
  if (body?.confirm!==true) return c.json({success:false,code:"invalid"},400);
  const input=action==="retry" && Number.isSafeInteger(body.id) && body.id>0 ? {id:body.id}
    :action==="test" && ["email","feishu"].includes(body.channel) && noticeKinds.includes(body.kind)
      && !(body.channel==="feishu" && body.kind==="replies") ? {channel:body.channel,kind:body.kind}:null;
  if(!input) return c.json({success:false,code:"invalid"},400);
  try {
    const result=await manualDelivery(c.env,c.get("user")!.id,input);
    if(!result)return c.json({success:false,code:"changed"},409);
    return c.json({success:true,result});
  } catch {return c.json({success:false,code:"unconfirmed"},503);}
});

import { noticeMessage,type NoticeKind } from "../../../shared/notification-message";
import { logDeliveries, reason, retrySource, type Retry, type Attempt } from "./delivery-log";
import { readBoundedJson } from "./response-json";
import type { Env } from "../types";
import { readEmailConfig, normalizeEmail, type EmailConfig } from "./email-config";
import { sendEmail } from "./email-providers";
import { seal, unseal } from "./crypto";
import { hmac } from "./sms-providers";
import { claimSmsBudget, smsHash } from "./sms-registration";

type AdminEvent = "comments" | "friends";
type Subscriber = { id: number; email: string };
type Settings = { hook: string; secret: string; comments: boolean; friends: boolean };
const key = "notification_feishu_v1";
const verified = `JOIN verified_emails v ON v.user_id=u.id AND v.email=lower(u.email)
  JOIN notification_preferences n ON n.user_id=u.id`;

export async function readBot(env: Env): Promise<Settings> {
  const row = await env.DB.prepare("SELECT value FROM system_configs WHERE key=?").bind(key).first<{ value: string }>();
  return row ? JSON.parse(await unseal(row.value, env, key)) : { hook: "", secret: "", comments: false, friends: false };
}

export function validBot(value: string) {
  return /^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9_-]{16,100}$/.test(value);
}

export async function writeBot(env: Env, data: Settings) {
  await env.DB.prepare(`INSERT INTO system_configs(key,value) VALUES(?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=unixepoch()`)
    .bind(key, await seal(JSON.stringify(data), env, key)).run();
}

async function sendBot(env: Env, type: AdminEvent, bot: Settings, test=false) {
  return sendBotText(env,bot,noticeMessage(type,"feishu",test).text);
}

export async function sendBotText(env:Env, bot:Settings, text:string) {
  const now = Math.floor(Date.now() / 1000);
  await claimSmsBudget(env, "feishu:" + Math.floor(now / 60), 5, now + 60);
  const timestamp = String(now);
  const sign = bot.secret ? btoa(String.fromCharCode(...await hmac(timestamp + "\n" + bot.secret, ""))) : "";
  const result = await fetch(bot.hook, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(4500),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      msg_type: "text", content: { text },
      ...(sign ? { timestamp, sign } : {}),
    }),
  });
  if (!result.ok) {
    await result.body?.cancel();
    throw new Error("Notification rejected");
  }
  if ((await readBoundedJson(result, 64 * 1024)).code !== 0) throw new Error("Notification rejected");
}

type Notice = Subscriber & { event: string };
type Manual = { test:boolean; retry?:Retry };
const nextEvent=(event:string,previous?:Retry)=>previous ? previous.event.split("~")[0]+"~"+previous.id : event;
const canManage = "(u.role='superadmin' OR (u.role='admin' AND u.workspace_access='manage'))";

async function reserveMail(env: Env, config: EmailConfig, kind: NoticeKind | "incident", subscribers: Notice[], manual?:Manual) {
  if (!subscribers.length) return [];
  const day = Math.floor(Date.now() / 86400000);
  const expires = (day + 1) * 86400;
  const notices = await Promise.all(subscribers.map(async user => {
    let email: string;
    try { email = normalizeEmail(user.email); } catch { return null; }
    const recipient = await smsHash(env, "email", email);
    if (manual?.retry && recipient!==manual.retry.destination) return null;
    return { ...user, email, recipient, receipt:nextEvent(user.event+":"+user.id,manual?.retry), bucket: "notice-to:" + recipient + ":" + day };
  }));
  const valid = notices.filter(row => row !== null);
  if (!valid.length) return [];
  const site = "email-total:" + day, shared = "notice-total:" + day;
  // Keep every receipt next to its three counters in one D1 transaction.
  // changes() is scoped to the previous INSERT, including an ignored duplicate.
  // Recheck verified address, subscription and workspace access at reservation.
  const receipt = env.DB.prepare(`INSERT OR IGNORE INTO notification_receipts(event)
    SELECT ? FROM users u ${manual?.test || kind==="incident" ? "JOIN verified_emails v ON v.user_id=u.id AND v.email=lower(u.email)" : verified}
    WHERE u.id=? AND v.email=? AND u.status='active'
    AND ${kind==="incident" ? canManage+" AND EXISTS (SELECT 1 FROM incident_mail WHERE user_id=u.id)" : manual?.test ? canManage : "n."+kind+"=1"+(kind==="replies"?"":" AND "+canManage)}
    AND unixepoch() < ? AND NOT EXISTS (
      SELECT 1 FROM sms_rate_limits WHERE expires_at>unixepoch() AND
      ((bucket=? AND attempts>=?) OR (bucket=? AND attempts>=?) OR (bucket=? AND attempts>=?)))`);
  const budget = env.DB.prepare(`INSERT INTO sms_rate_limits(bucket,attempts,expires_at)
    SELECT value,1,? FROM json_each(?) WHERE changes()=1
    ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN expires_at<=unixepoch() THEN 1 ELSE attempts+1 END,
      expires_at=excluded.expires_at`);
  const results = await env.DB.batch(valid.flatMap(row => [
    receipt.bind(row.receipt, row.id, row.email, expires,
      row.bucket, config.recipientDaily, shared, Math.ceil(config.totalDaily / 2), site, config.totalDaily),
    budget.bind(expires, JSON.stringify([row.bucket, shared, site])),
  ]));
  return valid.filter((_, i) => results[2*i].meta.changes === 1 && results[2*i+1].meta.changes === 3);
}

export async function incidentMail(env:Env,event:string, text:string) {
  const config=await readEmailConfig(env);
  if (!config.notificationsEnabled) return false;
  const {results}=await env.DB.prepare(`SELECT u.id,u.email FROM users u JOIN incident_mail i ON i.user_id=u.id
    WHERE u.status='active' AND ${canManage} ORDER BY u.id LIMIT 5`).all<Subscriber>();
  const queue=await reserveMail(env,config,"incident",results.map(user=>({...user,event})));
  const resultsSent=await Promise.allSettled(queue.map(row=>sendEmail(config,row.email,{subject:"Shirine · 运行提醒",text})));
  return !!queue.length && resultsSent.every(r=>r.status==="fulfilled");
}

async function deliver(env: Env, config: EmailConfig, kind: NoticeKind, subscribers: Notice[], manual?:Manual) {
  const queue=await reserveMail(env,config,kind,subscribers,manual);
  if (!queue.length) return;
  const message=noticeMessage(kind,"email",manual?.test);
  const deliveries:Attempt[]=[];
  // Leave room for other connections and finish the queue even if a provider rejects one message.
  let failed = false;
  await Promise.all(Array.from({ length: Math.min(queue.length, 4) }, async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      let result:Attempt["result"]="accepted";
      try { await sendEmail(config, row.email, message); } catch (error) { failed = true;result=reason(error); }
      deliveries.push({event:row.receipt,userId:row.id,destination:row.recipient,kind,channel:"email",
        result,attempt:(manual?.retry?.attempt??0)+1,test:!!manual?.test,previous:manual?.retry?.id??null});
    }
  }));
  await logDeliveries(env,deliveries);
  if (failed && !manual) throw new Error("Notification rejected");
  return deliveries[0]?.result;
}

async function cleanup(env: Env) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM notification_receipts WHERE created_at<unixepoch()-2592000"),
    env.DB.prepare("DELETE FROM sms_rate_limits WHERE expires_at<=unixepoch()"),
  ]);
}

export async function notifyStaff(env: Env, type: AdminEvent, id: number, version = 0) {
  const source = type === "comments" ? "discussion_queue" : "friends";
  if (!await env.DB.prepare(`SELECT 1 FROM ${source} WHERE id=?${type === "friends" ? " AND accepted=0 AND return_reason=''" : ""}`).bind(id).first()) return;
  const event = type + ":" + id + (version ? ":" + version : "");
  const bot = async () => {
    const settings = await readBot(env);
    if (!settings[type] || !validBot(settings.hook)) return;
    await deliverBot(env,type,settings,event);
  };
  const email = async () => {
    const config = await readEmailConfig(env);
    if (!config.notificationsEnabled) return;
    const users = await env.DB.prepare(`SELECT u.id, v.email FROM users u ${verified} WHERE u.status='active'
      AND ${canManage} AND n.${type}=1 ORDER BY u.id LIMIT 20`)
      .all<Subscriber>();
    await deliver(env, config, type, users.results.map(user => ({ ...user, event })));
  };
  const results = await Promise.allSettled([bot(), email(), cleanup(env)]);
  if (results.some(item => item.status === "rejected")) throw new Error("Notification unavailable");
}

export async function notifyReplies(env: Env, lastId: number, count = 1) {
  if (!Number.isSafeInteger(lastId) || !Number.isInteger(count) || count < 1 || count > 30 || lastId < count) return;
  const config = await readEmailConfig(env);
  if (!config.notificationsEnabled) return;
  // One approval INSERT allocates consecutive IDs. Only newly published replies to
  // another member count. Neither the body nor a bearer URL enters any message.
  const rows=await repliesFor(env,lastId,count);
  if (!rows.results.length) return;
  await cleanup(env);
  await deliver(env, config, "replies", rows.results.map(row => ({ ...row, event: "reply:" + row.reply })));
}

async function repliesFor(env:Env,lastId:number,count:number) {
  return env.DB.prepare(`SELECT u.id,v.email, c.id AS reply FROM discussion_comments c
    JOIN discussion_comments p ON p.id=c.parent_id AND p.thread_key=c.thread_key
    JOIN users u ON u.id=p.user_id ${verified}
    JOIN discussion_threads t ON t.key=c.thread_key
    WHERE c.id BETWEEN ? AND ? AND c.deleted=0 AND p.deleted=0 AND u.status='active'
    AND (c.user_id IS NULL OR c.user_id!=p.user_id) AND t.policy!='off' AND n.replies=1
    AND NOT EXISTS(SELECT 1 FROM discussion_reads r WHERE r.user_id=u.id AND r.comment_id=c.id)
    AND (EXISTS(SELECT 1 FROM posts WHERE id=t.post_id AND draft=0 AND comment_enabled=1)
      OR EXISTS(SELECT 1 FROM moments WHERE id=t.moment_id AND draft=0)
      OR EXISTS(SELECT 1 FROM albums WHERE id=t.album_id AND draft=0))
    ORDER BY c.id`).bind(lastId - count + 1, lastId).all<Subscriber & { reply: number }>();
}

async function deliverBot(env:Env,type:AdminEvent,settings:Settings,event:string,manual?:Manual) {
  const destination=await smsHash(env,"notice-bot",settings.hook);
  if (manual?.retry && manual.retry.destination!==destination) return;
  const receipt=nextEvent(event+":bot",manual?.retry);
  const claim=await env.DB.prepare("INSERT OR IGNORE INTO notification_receipts(event) VALUES(?)").bind(receipt).run();
  if (!claim.meta.changes) return;
  let result:Attempt["result"]="accepted";
  try { await sendBot(env,type,settings,manual?.test); } catch (error) { result=reason(error); }
  await logDeliveries(env,[{event:receipt,userId:null,destination,kind:type,channel:"feishu",test:!!manual?.test,
    result,attempt:(manual?.retry?.attempt??0)+1,previous:manual?.retry?.id??null}]);
  if (result!=="accepted" && !manual) throw new Error("Notification rejected");
  return result;
}

// No arbitrary destination or text: a test goes to the configured bot or
// the acting manager's own verified mailbox. A retry must still be relevant.
export async function manualDelivery(env:Env,actor:number,request:{id:number}|{channel:"email"|"feishu";kind:NoticeKind}) {
  const retry="id" in request ? await retrySource(env,request.id) : null;
  if ("id" in request && !retry) return;
  const entry="id" in request ? retry! : request;
  const {channel,kind}=entry;
  const test=!retry || !!retry.test;
  const event=retry?.event ?? "test:"+crypto.randomUUID();
  const [,source,version]=event.split("~")[0].split(":");
  const manual={test,retry:retry??undefined};
  if(!test && kind!=="replies"){
    const current=kind==="comments"
      ? await env.DB.prepare("SELECT 1 FROM discussion_queue WHERE id=?").bind(Number(source)).first()
      : await env.DB.prepare("SELECT 1 FROM friends WHERE id=? AND accepted=0 AND return_reason='' AND review_version=?")
        .bind(Number(source),event.split("~")[0].split(":").length===4?Number(version):0).first();
    if(!current)return;
  }
  if(channel==="feishu") {
    const bot=await readBot(env);
    if(kind==="replies" || !validBot(bot.hook) || (!test && !bot[kind]))return;
    return deliverBot(env,kind,bot,event,manual);
  }
  const config=await readEmailConfig(env);
  if(!config.notificationsEnabled || (test && retry && retry.userId!==actor))return;
  const id=test?actor:retry?.userId;
  if(!id)return;
  let subscriber:Subscriber|undefined|null;
  if (kind==="replies" && !test) {
    subscriber=(await repliesFor(env,Number(source),1)).results.find(row=>row.id===id);
  } else {
    subscriber=await env.DB.prepare("SELECT id,email FROM users WHERE id=? AND status='active'").bind(id).first<Subscriber>();
  }
  if(!subscriber)return;
  return deliver(env,config,kind,[{...subscriber,event}],manual);
}

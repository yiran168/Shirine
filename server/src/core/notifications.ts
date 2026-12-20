import { readBoundedJson } from "./response-json";
import type { Env } from "../types";
import { readEmailConfig, normalizeEmail, type EmailConfig } from "./email-config";
import { sendEmail } from "./email-providers";
import { seal, unseal } from "./oauth-config";
import { hmac } from "./sms-providers";
import { claimSmsBudget, smsHash } from "./sms-registration";

type AdminEvent = "comments" | "friends";
type Subscriber = { id: number; email: string };
type Settings = { hook: string; secret: string; comments: boolean; friends: boolean };
const key = "notification_feishu_v1";
const labels = { comments: "有新的评论等待审核", friends: "有新的友链申请等待审核", replies: "你收到了一条新回复" };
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

async function sendBot(env: Env, type: AdminEvent, bot: Settings) {
  const now = Math.floor(Date.now() / 1000);
  await claimSmsBudget(env, "feishu:" + Math.floor(now / 60), 5, now + 60);
  const timestamp = String(now);
  const sign = bot.secret ? btoa(String.fromCharCode(...await hmac(timestamp + "\n" + bot.secret, ""))) : "";
  const result = await fetch(bot.hook, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(4500),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      msg_type: "text", content: { text: "Shirine · " + labels[type] + "，请前往管理后台查看。" },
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
const canManage = "(u.role='superadmin' OR (u.role='admin' AND u.workspace_access='manage'))";

async function deliver(env: Env, config: EmailConfig, kind: keyof typeof labels, subscribers: Notice[]) {
  if (!subscribers.length) return;
  const day = Math.floor(Date.now() / 86400000);
  const expires = (day + 1) * 86400;
  const notices = await Promise.all(subscribers.map(async user => {
    let email: string;
    try { email = normalizeEmail(user.email); } catch { return null; }
    const recipient = await smsHash(env, "email", email);
    return { ...user, email, bucket: "notice-to:" + recipient + ":" + day };
  }));
  const valid = notices.filter(row => row !== null);
  if (!valid.length) return;
  const site = "email-total:" + day, shared = "notice-total:" + day;
  // Keep every receipt next to its three counters in one D1 transaction.
  // changes() is scoped to the previous INSERT, including an ignored duplicate.
  // Recheck verified address, subscription and workspace access at reservation.
  const receipt = env.DB.prepare(`INSERT OR IGNORE INTO notification_receipts(event)
    SELECT ? FROM users u ${verified} WHERE u.id=? AND v.email=? AND u.status='active'
    AND n.${kind}=1 ${kind === "replies" ? "" : "AND " + canManage}
    AND unixepoch() < ? AND NOT EXISTS (
      SELECT 1 FROM sms_rate_limits WHERE expires_at>unixepoch() AND
      ((bucket=? AND attempts>=?) OR (bucket=? AND attempts>=?) OR (bucket=? AND attempts>=?)))`);
  const budget = env.DB.prepare(`INSERT INTO sms_rate_limits(bucket,attempts,expires_at)
    SELECT value,1,? FROM json_each(?) WHERE changes()=1
    ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN expires_at<=unixepoch() THEN 1 ELSE attempts+1 END,
      expires_at=excluded.expires_at`);
  const results = await env.DB.batch(valid.flatMap(row => [
    receipt.bind(row.event + ":" + row.id, row.id, row.email, expires,
      row.bucket, config.recipientDaily, shared, Math.ceil(config.totalDaily / 2), site, config.totalDaily),
    budget.bind(expires, JSON.stringify([row.bucket, shared, site])),
  ]));
  const queue = valid.filter((_, i) => results[2*i].meta.changes === 1 && results[2*i+1].meta.changes === 3);
  const action = kind === "replies" ? "在个人中心查看未读回复" : "在管理后台查看";
  const message = {
    subject: "Shirine · " + labels[kind],
    text: labels[kind] + "。请登录 Shirine，" + action + "。你可以在个人中心关闭此类通知。",
  };
  // Leave room for other connections and finish the queue even if a provider rejects one message.
  let failed = false;
  await Promise.all(Array.from({ length: Math.min(queue.length, 4) }, async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      try { await sendEmail(config, row.email, message); } catch { failed = true; }
    }
  }));
  if (failed) throw new Error("Notification rejected");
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
    const claim = await env.DB.prepare("INSERT OR IGNORE INTO notification_receipts(event) VALUES(?)").bind(event + ":bot").run();
    if (claim.meta.changes) await sendBot(env, type, settings);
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
  const rows = await env.DB.prepare(`SELECT u.id,v.email, c.id AS reply FROM discussion_comments c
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
  if (!rows.results.length) return;
  await cleanup(env);
  await deliver(env, config, "replies", rows.results.map(row => ({ ...row, event: "reply:" + row.reply })));
}

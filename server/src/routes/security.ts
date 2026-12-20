import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { Env, Variables } from "../types";
import { generateSalt, hashPassword, managedAdminName } from "../core/auth";
import { inBackground } from "../core/background";
import { normalizeEmail, readEmailConfig, type EmailConfig } from "../core/email-config";
import { accountCode } from "../core/email-content";
import { sendEmail } from "../core/email-providers";
import { requireAuth } from "../core/middleware";
import { digest, randomValue } from "../core/oauth-config";
import { claimSmsBudget, SmsError, smsHash } from "../core/sms-registration";
import { verifyTurnstile } from "../core/turnstile";

type App = { Bindings: Env; Variables: Variables };
type Account = { id: number; email: string; session_version: number; external: number; verified: number };
type Purpose = "verify" | "reset";
const idPattern = /^[\w-]{43}$/;
const invalid = "验证码已失效或不正确，请重新获取";
export const securityRouter = new Hono<App>();
securityRouter.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
});
securityRouter.onError((err, c) => {
  if (err instanceof SmsError) return c.json({ success: false, error: err.message }, err.status);
  return c.json({ success: false, error: "账号服务暂不可用" }, 503);
});

const accountQuery = `SELECT u.id, lower(u.email) AS email, u.session_version,
  (lower(u.username)=? OR EXISTS(SELECT 1 FROM oauth_accounts o WHERE o.user_id=u.id)) AS external,
  EXISTS(SELECT 1 FROM verified_emails v WHERE v.user_id=u.id AND v.email=lower(u.email)) AS verified
  FROM users u WHERE u.status='active'`;

async function account(c: Context<App>) {
  const user = c.get("user");
  if (!user) throw new SmsError("请先登录", 403);
  const row = await c.env.DB.prepare(accountQuery + " AND u.id=? AND u.session_version=?")
    .bind(managedAdminName(c.env), user.id, user.sessionVersion).first<Account>();
  if (!row) throw new SmsError("请重新登录", 403);
  return row;
}

function mailbox(row: Account) {
  if (row.external) return "";
  try { return normalizeEmail(row.email); } catch { return ""; }
}

securityRouter.get("/", requireAuth, async c => {
  const row = await account(c);
  // A broken mail service must not prevent password changes or session revocation.
  const config = await readEmailConfig(c.env).catch(() => null);
  const email = mailbox(row);
  return c.json({
    success: true, userId: row.id, canChangePassword: !row.external,
    maskedEmail: email ? email[0] + "***" + email.slice(email.indexOf("@")) : "",
    verified: !!row.verified && !!email, canVerify: !!email && !row.verified && !!(config?.recoveryEnabled || config?.notificationsEnabled),
    canNotify: !!config?.notificationsEnabled && !!email && !!row.verified,
  });
});

async function validate(c: Context<App>, request: boolean) {
  const body = await c.req.json().catch(() => null);
  if (!body || (body.purpose !== "verify" && body.purpose !== "reset")) throw new SmsError("请选择验证码用途");
  const purpose: Purpose = body.purpose;
  const config = await readEmailConfig(c.env);
  if (!config.recoveryEnabled && (purpose !== "verify" || !config.notificationsEnabled)) throw new SmsError("该邮件功能未开启", 403);
  const now = Math.floor(Date.now() / 1000);
  const ip = await smsHash(c.env, "ip", c.req.header("CF-Connecting-IP") || "local");
  await claimSmsBudget(c.env, `account-${request ? "send" : "check"}:${ip}:${Math.floor(now / 600)}`, 25, now + 600);
  const check = await verifyTurnstile(c, body.turnstileToken, "recovery");
  if (!check.success) throw new SmsError(check.message || "请先完成人机验证");
  let email: string;
  let owner: Account | undefined;
  if (purpose === "verify") {
    owner = await account(c);
    email = mailbox(owner);
    if (!email || owner.verified || body.expectedUserId !== owner.id) throw new SmsError("请检查当前账号和邮箱状态", 403);
  } else {
    try { email = normalizeEmail(body.email); } catch { throw new SmsError("请输入有效邮箱地址"); }
  }
  const hash = await smsHash(c.env, "email", email);
  return { purpose, config, now, ip, email, owner, hash, body };
}

function newCode() {
  const random = new Uint32Array(1);
  do { crypto.getRandomValues(random); } while (random[0] >= 4294000000);
  return String(random[0] % 1000000).padStart(6, "0");
}

async function deliver(env: Env, config: EmailConfig, purpose: Purpose, id: string, email: string,
  hash: string, browserHash: string, now: number, owner?: Account) {
  const user = owner ?? await env.DB.prepare(accountQuery + ` AND u.id=(SELECT user_id FROM verified_emails WHERE email=?)`)
    .bind(managedAdminName(env), email).first<Account>();
  if (!user || mailbox(user) !== email || (purpose === "reset" && !user.verified)) return;
  // Shared hard limit across registration, recovery and notifications.
  const day = Math.floor(now / 86400);
  await claimSmsBudget(env, `email-total:${day}`, config.totalDaily, (day + 1) * 86400);
  const code = newCode();
  const codeHash = await smsHash(env, "account-" + purpose, id + "\0" + hash + "\0" + code);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM account_challenges WHERE expires_at<=?").bind(now),
    env.DB.prepare(`INSERT INTO account_challenges
      (id,purpose,user_id,session_version,recipient_hash,browser_hash,code_hash,expires_at)
      VALUES(?,?,?,?,?,?,?,?)`).bind(id, purpose, user.id, user.session_version, hash, browserHash, codeHash, now + 300),
  ]);
  await sendEmail(config, email, accountCode(purpose, code));
  await env.DB.prepare("UPDATE account_challenges SET issued=1 WHERE id=?").bind(id).run();
}

securityRouter.post("/send", async c => {
  const { purpose, config, now, ip, email, hash, owner } = await validate(c, true);
  const day = Math.floor(now / 86400), hour = Math.floor(now / 3600);
  await claimSmsBudget(c.env, `account-ip:${ip}:${hour}`, config.ipHourly, (hour + 1) * 3600);
  await claimSmsBudget(c.env, `account-cooldown:${purpose}:${hash}`, 1, now + 60);
  await claimSmsBudget(c.env, `account-recipient:${hash}:${day}`, config.recipientDaily, (day + 1) * 86400);
  await c.env.DB.prepare("DELETE FROM sms_rate_limits WHERE expires_at<=?").bind(now).run();
  const cookieName = "shirine_" + purpose;
  const previous = getCookie(c, cookieName) || "";
  const browser = idPattern.test(previous) ? previous : randomValue();
  const id = randomValue();
  setCookie(c, cookieName, browser, {
    path: "/api/auth", maxAge: 600, httpOnly: true, sameSite: "Strict",
    secure: c.env.ENVIRONMENT === "production" || new URL(c.req.url).protocol === "https:",
  });
  // Always return the same challenge shape, even for unknown or ineligible accounts.
  await inBackground(c, deliver(c.env, config, purpose, id, email, hash, await digest(browser), now, owner));
  return c.json({ success: true, challengeId: id, retryAfter: 60, expiresIn: 300 });
});

securityRouter.post("/confirm", async c => {
  const { purpose, body, email, hash, owner } = await validate(c, false);
  const { challengeId, code, newPassword } = body;
  const browser = getCookie(c, "shirine_" + purpose) || "";
  if (!idPattern.test(browser) || typeof challengeId !== "string" || !idPattern.test(challengeId)
    || typeof code !== "string" || !/^\d{6}$/.test(code)) throw new SmsError(invalid);
  if (purpose === "reset" && (typeof newPassword !== "string" || newPassword.length < 6 || newPassword.length > 128))
    throw new SmsError("新密码长度须为 6 至 128 个字符");
  const db = c.env.DB;
  const challenge = await db.prepare(`UPDATE account_challenges SET attempts=attempts+1 WHERE id=?
    AND purpose=? AND recipient_hash=? AND browser_hash=? AND issued=1 AND used_at IS NULL
    AND expires_at>unixepoch() AND attempts<5 RETURNING user_id,session_version,code_hash`)
    .bind(challengeId, purpose, hash, await digest(browser)).first<{user_id: number; session_version: number; code_hash: string}>();
  const expected = await smsHash(c.env, "account-" + purpose, challengeId + "\0" + hash + "\0" + code);
  if (!challenge || (owner && owner.id !== challenge.user_id)) throw new SmsError(invalid);
  let mismatch = challenge.code_hash.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ (challenge.code_hash.charCodeAt(i) || 0);
  if (mismatch) throw new SmsError(invalid);

  // Recheck identity, credential version and the one-use proof in the write.
  const valid = `id=? AND session_version=? AND lower(email)=? AND status='active'
    AND lower(username)<>? AND NOT EXISTS(SELECT 1 FROM oauth_accounts WHERE user_id=users.id)
    AND EXISTS(SELECT 1 FROM account_challenges WHERE id=? AND used_at IS NULL AND issued=1 AND expires_at>unixepoch())`;
  const args = [challenge.user_id, challenge.session_version, email, managedAdminName(c.env), challengeId];
  const salt = generateSalt();
  const change = purpose === "verify"
    ? db.prepare(`INSERT OR IGNORE INTO verified_emails (user_id,email)
        SELECT id,lower(email) FROM users WHERE ${valid}`).bind(...args)
    : db.prepare(`UPDATE users SET password_hash=?,salt=?,session_version=session_version+1,updated_at=unixepoch()
        WHERE ${valid} AND EXISTS(SELECT 1 FROM verified_emails WHERE user_id=users.id AND email=lower(users.email))`).bind(await hashPassword(newPassword, salt), salt, ...args);
  const [result] = await db.batch([change, db.prepare("UPDATE account_challenges SET used_at=unixepoch() WHERE id=?").bind(challengeId)]);
  if (result.meta.changes !== 1) throw new SmsError(invalid);
  return c.json({ success: true });
});

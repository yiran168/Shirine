import { Hono, type Context } from "hono";
import { TOTP, Secret } from "otpauth";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { requireAuth } from "../core/middleware";
import { readOAuthConfig } from "../core/oauth-config";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { issueSession } from "../core/device-login";
import { digest, randomValue, seal, unseal } from "../core/crypto";
import { isManagedAdmin, verifyPassword } from "../core/auth";
import type { Env, Variables, UserPayload } from "../types";

type App = { Bindings: Env; Variables: Variables };
type C = Context<App>;
type Factor = { secret: string; last_step: number; credential: string | null };
const bad = { success: false, error: "验证已过期或凭据不正确，请重新验证" };
const label = (id: number) => "sign-in-factor:" + id;
const current = () => Math.floor(Date.now() / 30000);
async function site(c: C) {
  const origin = c.req.header("Origin") || new URL(c.req.url).origin;
  const url = new URL(origin);
  const dev = c.env.ENVIRONMENT !== "production" && url.hostname === "localhost";
  if (
    !dev &&
    (url.protocol !== "https:" ||
      (origin !== new URL(c.req.url).origin &&
        !c.env.ALLOWED_ORIGINS?.split(",")
          .map((x) => x.trim())
          .includes(origin) &&
        (await readOAuthConfig(c.env)).origin !== origin))
  )
    return;
  return { origin, rpID: url.hostname };
}
async function challenge(db: D1Database, u: UserPayload, purpose: string, value: string) {
  const id = randomValue();
  await db.batch([
    db.prepare(
      "DELETE FROM factor_challenges WHERE id IN(SELECT id FROM factor_challenges WHERE expires<=unixepoch() LIMIT 32)",
    ),
    db
      .prepare(
        "INSERT INTO factor_challenges(id,user_id,version,purpose,value,expires) VALUES(?,?,?,?,?,unixepoch()+240)",
      )
      .bind(await digest(id), u.id, u.sessionVersion, purpose, value),
  ]);
  return id;
}
async function take(db: D1Database, id: unknown, purpose: string) {
  if (typeof id !== "string" || id.length !== 43) return;
  return db
    .prepare(
      "DELETE FROM factor_challenges WHERE id=? AND purpose=? AND expires>unixepoch() RETURNING user_id,version,value",
    )
    .bind(await digest(id), purpose)
    .first<{ user_id: number; version: number; value: string }>();
}
function step(secret: string, token: unknown) {
  if (typeof token !== "string" || !/^\d{6}$/.test(token)) return -1;
  const timestamp = Date.now();
  const delta = new TOTP({ secret: Secret.fromBase32(secret) }).validate({ token, window: 1, timestamp });
  return delta === null ? -1 : Math.floor(timestamp / 30000) + delta;
}
async function consume(c: C, id: number, row: Factor, token: unknown) {
  if (typeof token !== "string") return false;
  const db = c.env.DB;
  if (/^[\w-]{20}$/.test(token))
    return !!(await db
      .prepare("DELETE FROM recovery_tokens WHERE user_id=? AND token=? RETURNING user_id")
      .bind(id, await digest(token))
      .first());
  const n = step(await unseal(row.secret, c.env, label(id)), token);
  return (
    n > row.last_step &&
    !!(await db
      .prepare(
        "UPDATE sign_in_factors SET last_step=? WHERE user_id=? AND secret=? AND last_step<? RETURNING user_id",
      )
      .bind(n, id, row.secret, n)
      .first())
  );
}
const factor = (db: D1Database, id: number) =>
  db.prepare("SELECT * FROM sign_in_factors WHERE user_id=?").bind(id).first<Factor>();
export async function afterPassword(c: C, u: UserPayload) {
  const row = await factor(c.env.DB, u.id);
  if (!row) return;
  const key = row.credential ? JSON.parse(row.credential) : null;
  const rp = key && (await site(c));
  const options =
    rp && rp.rpID === key.rpID
      ? await generateAuthenticationOptions({
          rpID: rp.rpID,
          userVerification: "required",
          allowCredentials: [{ id: key.id }],
        })
      : null;
  const id = await challenge(
    c.env.DB,
    u,
    "login",
    JSON.stringify({ challenge: options?.challenge, origin: rp?.origin }),
  );
  return c.json({ success: false, code: "SECOND_FACTOR", id, options, error: "请完成二次验证" }, 403);
}
export const factors = new Hono<App>();
factors.post("/complete", authAttemptBudget(12, 300), async (c) => {
  const db = c.env.DB,
    body = await c.req.json();
  const pending = await take(db, body.id, "login");
  if (!pending) return c.json(bad, 403);
  const u = await db
    .prepare(
      "SELECT id,username,role,session_version sessionVersion FROM users WHERE id=? AND session_version=? AND status='active'",
    )
    .bind(pending.user_id, pending.version)
    .first<UserPayload>();
  const row = u && (await factor(db, u.id));
  if (!u || !row) return c.json(bad, 403);
  if (body.response && row.credential) {
    try {
      const key = JSON.parse(row.credential),
        stored = JSON.parse(pending.value),
        rp = await site(c);
      if (
        !rp ||
        rp.origin !== stored.origin ||
        !stored.challenge ||
        key.rpID !== rp.rpID ||
        key.id !== body.response.id
      )
        return c.json(bad, 403);
      const r = await verifyAuthenticationResponse({
        response: body.response,
        expectedChallenge: stored.challenge,
        expectedRPID: rp.rpID,
        expectedOrigin: rp.origin,
        requireUserVerification: true,
        credential: { ...key, publicKey: Uint8Array.from(key.publicKey) },
      });
      if (!r.verified) return c.json(bad, 403);
      key.counter = r.authenticationInfo.newCounter;
      if (
        !(await db
          .prepare(
            "UPDATE sign_in_factors SET credential=? WHERE user_id=? AND credential=? RETURNING user_id",
          )
          .bind(JSON.stringify(key), u.id, row.credential)
          .first())
      )
        return c.json(bad, 403);
    } catch {
      return c.json(bad, 403);
    }
  } else if (!(await consume(c, u.id, row, body.code))) return c.json(bad, 403);
  const token = await issueSession(c, u, "mfa");
  const secure =
    c.env.ENVIRONMENT === "production" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(c.req.url).hostname);
  c.header(
    "Set-Cookie",
    `shirine_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure ? "; Secure" : ""}`,
  );
  return c.json({ success: true, token: c.req.header("X-Shirine-Session") === "cookie" ? undefined : token });
});
factors.get("/", requireAuth, async (c) => {
  const u = c.get("user")!,
    db = c.env.DB,
    row = await factor(db, u.id);
  const local = !(await db.prepare("SELECT 1 FROM oauth_accounts WHERE user_id=?").bind(u.id).first());
  return c.json({
    success: true,
    available: local && (u.role !== "user" || !!row),
    enabled: !!row,
    passkey: !!row?.credential,
  });
});
factors.post("/manage", requireAuth, authAttemptBudget(12, 300), async (c) => {
  const db = c.env.DB,
    u = c.get("user")!,
    body = await c.req.json(),
    row = await factor(db, u.id);
  if (!row && u.role === "user") return c.json(bad, 403);
  const acct = await db
    .prepare(
      "SELECT salt,password_hash FROM users WHERE id=? AND session_version=? AND NOT EXISTS(SELECT 1 FROM oauth_accounts WHERE user_id=users.id)",
    )
    .bind(u.id, u.sessionVersion)
    .first<{ salt: string; password_hash: string }>();
  const pw = body.password;
  if (
    !acct ||
    typeof pw !== "string" ||
    !pw ||
    pw.length > 128 ||
    !(isManagedAdmin(u, c.env)
      ? pw === c.env.ADMIN_PASSWORD || pw === c.env.ADMIN_PASSWORD?.trim()
      : await verifyPassword(pw, acct.salt, acct.password_hash))
  )
    return c.json(bad, 403);
  if (body.action === "begin" && !row) {
    const secret = new Secret({ size: 20 }).base32;
    const id = await challenge(db, u, "enable", await seal(secret, c.env, label(u.id)));
    return c.json({ success: true, id, secret });
  }
  if (body.action === "enable" && !row) {
    const item = await take(db, body.id, "enable");
    if (!item || item.user_id !== u.id || item.version !== u.sessionVersion) return c.json(bad, 403);
    const n = step(await unseal(item.value, c.env, label(u.id)), body.code);
    if (n < current() - 1) return c.json(bad, 403);
    const codes = Array.from({ length: 8 }, () => randomValue().slice(0, 20));
    await db.batch([
      db
        .prepare("INSERT INTO sign_in_factors(user_id,secret,last_step) VALUES(?,?,?)")
        .bind(u.id, item.value, n),
      ...(await Promise.all(
        codes.map(async (code) =>
          db.prepare("INSERT INTO recovery_tokens(user_id,token) VALUES(?,?)").bind(u.id, await digest(code)),
        ),
      )),
      db.prepare("UPDATE users SET session_version=session_version+1 WHERE id=?").bind(u.id),
    ]);
    return c.json({ success: true, codes });
  }
  if (!row) return c.json(bad, 403);
  if (body.action === "disable" && (await consume(c, u.id, row, body.code))) {
    await db.batch(
      [
        "DELETE FROM sign_in_factors WHERE user_id=?",
        "DELETE FROM recovery_tokens WHERE user_id=?",
        "DELETE FROM factor_challenges WHERE user_id=?",
        "UPDATE users SET session_version=session_version+1 WHERE id=?",
      ].map((sql) => db.prepare(sql).bind(u.id)),
    );
    return c.json({ success: true });
  }
  const rp = await site(c);
  if (!rp) return c.json(bad, 403);
  if (body.action === "register" && (await consume(c, u.id, row, body.code))) {
    const options = await generateRegistrationOptions({
      rpName: "Shirine",
      rpID: rp.rpID,
      userName: u.username,
      authenticatorSelection: { userVerification: "required" },
    });
    const id = await challenge(
      db,
      u,
      "register",
      JSON.stringify({ challenge: options.challenge, origin: rp.origin }),
    );
    return c.json({ success: true, id, options });
  }
  if (body.action === "finish") {
    const item = await take(db, body.id, "register");
    if (!item || item.user_id !== u.id || item.version !== u.sessionVersion) return c.json(bad, 403);
    const stored = JSON.parse(item.value);
    if (stored.origin !== rp.origin) return c.json(bad, 403);
    try {
      const result = await verifyRegistrationResponse({
        response: body.response,
        expectedChallenge: stored.challenge,
        expectedOrigin: rp.origin,
        expectedRPID: rp.rpID,
        requireUserVerification: true,
      });
      if (!result.verified) return c.json(bad, 403);
      const cred = result.registrationInfo.credential;
      const key = JSON.stringify({
        id: cred.id,
        publicKey: Array.from(cred.publicKey),
        counter: cred.counter,
        rpID: rp.rpID,
      });
      const updated = await db
        .prepare("UPDATE sign_in_factors SET credential=? WHERE user_id=? AND secret=? RETURNING user_id")
        .bind(key, u.id, row.secret)
        .first();
      if (updated) return c.json({ success: true });
    } catch {
      return c.json(bad, 403);
    }
  }
  return c.json(bad, 403);
});

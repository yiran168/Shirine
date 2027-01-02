import { signToken, verifyToken } from "./auth";
import type { Context } from "hono";
import type { Env, UserPayload, Variables } from "../types";
import { requireAuth } from "./middleware";
import { Hono } from "hono";
import { positiveId } from "./positive-id";

type App = { Bindings: Env; Variables: Variables };
export function deviceName(ua: string) {
  const system = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "—";
  const browser = /Edg/.test(ua)
    ? "Edge"
    : /Firefox|FxiOS/.test(ua)
      ? "Firefox"
      : /Chrome|CriOS/.test(ua)
        ? "Chrome"
        : /Safari/.test(ua)
          ? "Safari"
          : "Web";
  return system + " · " + browser;
}
export async function issueSession(c: Context<App>, user: UserPayload, via: string) {
  const token = await signToken(user, c.env.JWT_SECRET, c.env);
  const session = await verifyToken(token, c.env.JWT_SECRET, c.env);
  if (!session?.jti) throw new Error("Session unavailable");
  const db = c.env.DB,
    label = deviceName(c.req.header("User-Agent") || "");
  await db.batch([
    db.prepare(
      "DELETE FROM login_devices WHERE id IN (SELECT id FROM login_devices WHERE expires<=unixepoch() LIMIT 40)",
    ),
    db
      .prepare(
        `INSERT INTO login_devices(user_id,version,jti,label,via,expires,unfamiliar)
      VALUES(?,?,?,?,?,unixepoch()+604800, EXISTS(SELECT 1 FROM login_devices WHERE user_id=?)
      AND NOT EXISTS(SELECT 1 FROM login_devices WHERE user_id=? AND label=?))`,
      )
      .bind(user.id, session.sessionVersion, session.jti, label, via, user.id, user.id, label),
  ]);
  return token;
}
export const devices = new Hono<App>();
devices.use("*", requireAuth);
devices.get("/", async (c) => {
  const u = c.get("user")!;
  const result = await c.env.DB.prepare(
    `SELECT id,label,via,created,unfamiliar,jti=? AS current,
    (version=? AND expires>unixepoch() AND NOT EXISTS(SELECT 1 FROM revoked_tokens WHERE jti=d.jti)) AS active
    FROM login_devices d WHERE user_id=? ORDER BY current DESC, active DESC, id DESC LIMIT 60`,
  )
    .bind(u.jti, u.sessionVersion, u.id)
    .all();
  return c.json({ success: true, data: result.results });
});
devices.delete("/:id", async (c) => {
  const u = c.get("user")!,
    id = positiveId(c.req.param("id"));
  if (!id) return c.json({ success: false }, 400);
  const row = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO revoked_tokens(jti,user_id,expires_at)
    SELECT jti,user_id,expires FROM login_devices WHERE id=? AND user_id=? AND jti<>? AND version=? AND expires>unixepoch()
    RETURNING id`,
  )
    .bind(id, u.id, u.jti, u.sessionVersion)
    .first();
  return row ? c.json({ success: true }) : c.json({ success: false, error: "会话已变化，请刷新" }, 409);
});

import type { Env } from "../types";
import { digest } from "./crypto";
export const preferencesKey = "desk_preferences_v1";
export function preferences(o: Record<string, unknown> = {}) {
  return {
    performance: o.performance === true,
    search: o.search === true,
    traffic: o.traffic === true,
    limit:
      Number.isInteger(o.limit) && Number(o.limit) >= 20 && Number(o.limit) <= 6000 ? Number(o.limit) : 0,
    model: ["normal", "light", "auto"].includes(String(o.model)) ? String(o.model) : "normal",
    maintenance: o.maintenance === true,
  };
}
const settings = new WeakMap<object, { until: number; policy: ReturnType<typeof preferences> }>();
export function invalidate(env: Env) {
  settings.delete(env.DB);
}
export function cachedPolicy(env:Env){
  const prior=settings.get(env.DB);
  return prior&&prior.until>Date.now()?prior.policy:undefined;
}
export async function optionsFor(env: Env) {
  const cached = settings.get(env.DB);
  if (cached && cached.until > Date.now()) return cached.policy;
  const raw = await env.DB.prepare("SELECT value FROM system_configs WHERE key=?")
    .bind(preferencesKey)
    .first<string>("value");
  const policy = preferences(raw ? JSON.parse(raw) : {});
  settings.set(env.DB, { until: Date.now() + 15000, policy });
  return policy;
}
export function sample(db: D1Database, metric: string, segment: string, value: number) {
  return db
    .prepare(
      `INSERT INTO site_signals(day,metric,segment,samples,total,peak) VALUES((unixepoch()+28800)/86400,?,?,1,?,?)
    ON CONFLICT(day,metric,segment) DO UPDATE SET samples=samples+1,total=total+excluded.total,peak=max(peak,excluded.peak)`,
    )
    .bind(metric, segment, value, value);
}
export async function mediaTicket(env: Env, ip: string, limit: number) {
  if (!ip || !limit) return true;
  const bucket = "media:" + (await digest(env.JWT_SECRET + ";" + ip));
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `INSERT INTO oauth_rate_limits(bucket,attempts,expires_at) VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END,
    expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END RETURNING attempts`,
  )
    .bind(bucket, now + 60, now, now)
    .first<{ attempts: number }>();
  return !!row && row.attempts <= limit;
}
export function cleanQuery(q: unknown) {
  if (typeof q !== "string") return "";
  const word = q.trim().toLowerCase().replace(/ +/g, " ");
  if (
    !/^[\p{L}\p{N} \-]{2,32}$/u.test(word) ||
    /\d{5}|[a-z\d]{16}|password|token|secret|密码|验证码/i.test(word)
  )
    return "";
  return word;
}

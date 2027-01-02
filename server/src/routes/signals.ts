import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { requireAdmin, matchReader } from "../core/middleware";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { cleanQuery, invalidate, optionsFor, preferences, preferencesKey, sample } from "../core/signals";

export const signals = new Hono<{ Bindings: Env; Variables: Variables }>();
signals.post(
  "/",
  async (c, next) => {
    if (
      c.req.header("DNT") === "1" ||
      c.req.header("Sec-GPC") === "1" ||
      !c.req.header("Content-Type")?.includes("application/json")
    )
      return c.body(null, 204);
    const flags = await optionsFor(c.env);
    if (!flags.search && !flags.performance) return c.body(null, 204);
    await next();
  },
  authAttemptBudget(18, 60),
  async (c) => {
    const flags = await optionsFor(c.env),
      payload = await c.req.json().catch(() => null);
    if (!payload || typeof payload !== "object") return c.body(null, 400);
    const rows = [],
      db = c.env.DB;
    if (flags.performance)
      for (const key of ["page", "ttfb", "image", "mascot", "dns"]) {
        const value = payload[key];
        if (Number.isInteger(value) && value >= 0 && value <= 180000)
          rows.push(sample(db, key, payload.mobile === true ? "mobile" : "desktop", value));
      }
    const word = flags.search ? cleanQuery(payload.q) : "";
    if (word) rows.push(sample(db, "query", word, payload.empty === true ? 1 : 0));
    if (rows.length) await db.batch(rows);
    return c.body(null, 204);
  },
);
signals.use("/control", requireAdmin, matchReader);
signals.get("/control", async (c) => {
  const db = c.env.DB;
  const q =
    "SELECT metric,segment,sum(samples) count,sum(total) total,max(peak) peak FROM site_signals WHERE day>(unixepoch()+28800)/86400-7 AND ";
  const rows = await db.batch(
    ["metric NOT IN ('query','media')", "metric='query'", "metric='media'"].map((s) =>
      db.prepare(q + s + " GROUP BY metric,segment ORDER BY count DESC LIMIT 25"),
    ),
  );
  return c.json({ success: true, config: await optionsFor(c.env), data: rows.flatMap((r) => r.results) });
});
signals.put("/control", async (c) => {
  const input = await c.req.json(),
    previous = await optionsFor(c.env);
  if (!input?.config || JSON.stringify(previous) !== JSON.stringify(preferences(input.previous)))
    return c.json({ success: false, error: "配置已变化，请刷新" }, 409);
  const config = preferences(input.config);
  const db = c.env.DB;
  if (config.maintenance && c.get("user")?.role !== "superadmin" && !previous.maintenance)
    return c.json({ success: false, error: "只有站长可以开启维护" }, 403);
  const prior = JSON.stringify(previous),
    target = JSON.stringify(config);
  const change = db
    .prepare(
      `INSERT INTO system_configs(key,value) SELECT ?,?
    WHERE ?=? OR EXISTS(SELECT 1 FROM system_configs WHERE key=? AND value=?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value=?`,
    )
    .bind(preferencesKey, target, prior, JSON.stringify(preferences()), preferencesKey, prior, prior);
  const remove = (metric: string) =>
    db
      .prepare(
        "DELETE FROM site_signals WHERE " +
          metric +
          " AND EXISTS(SELECT 1 FROM system_configs WHERE key=? AND value=?)",
      )
      .bind(preferencesKey, target);
  const rows = [change];
  if (!config.performance) rows.push(remove("metric NOT IN ('query','media','denied')"));
  if (!config.search) rows.push(remove("metric='query'"));
  if (!config.traffic) rows.push(remove("metric IN ('media','denied')"));
  const [saved] = await db.batch(rows);
  invalidate(c.env);
  if (!saved.meta.changes) return c.json({ success: false, error: "配置已变化，请刷新" }, 409);
  return c.json({ success: true, config });
});

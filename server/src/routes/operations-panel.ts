import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { requireReader, requireAdmin, matchReader } from "../core/middleware";
import { inventory } from "../core/desk";
import { captureCloud, cloudLimits, cloudReady, metricKeys, type CloudUsage } from "../core/cloud-metrics";
import { canEdit, canManage } from "../../../shared/workspace-access";
import { reportIncident } from "../core/operations";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { transfer } from "../core/media-transfer";
import { StorageError } from "../core/storage";

export const operations = new Hono<{ Bindings: Env; Variables: Variables }>();
operations.use("*", requireReader, matchReader);
operations.get("/search", async (c) => {
  const q = c.req.query("q")?.trim().slice(0, 100) || "";
  if (!q) return c.json({ success: true, data: [] });
  const user = c.get("user"),
    db = c.env.DB;
  const queries = [
    db
      .prepare(
        `SELECT kind,id,title,'' target FROM (${inventory}) WHERE instr(lower(title),lower(?)) OR cast(id AS TEXT)=? ORDER BY updated_at DESC LIMIT 16`,
      )
      .bind(q, q),
  ];
  if (canEdit(user))
    queries.push(
      db
        .prepare(
          "SELECT 'comment' kind,id,substr(content,1,90) title,thread_key target FROM discussion_comments WHERE deleted=0 AND instr(lower(content),lower(?)) ORDER BY id DESC LIMIT 6",
        )
        .bind(q),
    );
  if (canManage(user))
    queries.push(
      db
        .prepare(
          "SELECT 'user' kind,id,username title,'' target FROM users WHERE instr(lower(username),lower(?)) OR instr(lower(nickname),lower(?)) ORDER BY id DESC LIMIT 6",
        )
        .bind(q, q),
    );
  const groups = await db.batch(queries);
  return c.json({ success: true, data: groups.flatMap((r) => r.results) });
});
operations.get("/due", async (c) => {
  if (!canEdit(c.get("user"))) return c.json({ success: true, count: 0 });
  const count = await c.env.DB.prepare("SELECT count(*) n FROM desk_jobs WHERE state='due'").first<number>(
    "n",
  );
  return c.json({ success: true, count });
});
operations.use("*", requireAdmin);
operations.get("/", async (c) => {
  const db = c.env.DB;
  const [jobs, moves, usage, links, backup] = await db.batch([
    db.prepare(`SELECT * FROM (
      SELECT 'publish' task,kind,target_id id,due_at time,CASE WHEN issue='' THEN 'scheduled' ELSE 'failed' END state FROM publication_schedule
      UNION ALL SELECT action,kind,target_id,due,state FROM desk_jobs
      UNION ALL SELECT 'AI',kind,id,created_at,state FROM workbench_jobs
      UNION ALL SELECT 'report',task,week,created,status FROM studio_runs
      UNION ALL SELECT 'alert',category,count,last_at,delivery FROM site_incidents
    ) ORDER BY CASE WHEN state IN ('failed','due','changed') THEN 0 ELSE 1 END, time DESC LIMIT 60`),
    db.prepare(
      "SELECT source,destination,state,bytes,updated FROM media_transfers ORDER BY updated DESC LIMIT 100",
    ),
    db.prepare("SELECT day,payload,captured FROM cloud_usage ORDER BY day DESC LIMIT 7"),
    db.prepare("SELECT id,name,url FROM friends WHERE accepted=1 ORDER BY id DESC LIMIT 500"),
    db.prepare(
      "SELECT 'backup' task,'snapshot' kind,0 id,cast(value AS INTEGER) time,'verified' state FROM system_configs WHERE key='snapshot_verified'",
    ),
  ]);
  return c.json({
    success: true,
    data: {
      jobs: [...backup.results, ...jobs.results],
      moves: moves.results,
      usage: usage.results,
      ready: cloudReady(c.env),
      limits: await cloudLimits(db),
      links: links.results,
    },
  });
});
operations.put("/limits", async (c) => {
  const b = await c.req.json(),
    limits: CloudUsage = {};
  for (const k of metricKeys) {
    if (!b[k]) continue;
    if (!Number.isSafeInteger(b[k]) || b[k] < 1)
      return c.json({ success: false, error: "提醒值必须为正整数" }, 400);
    limits[k] = b[k];
  }
  await c.env.DB.prepare("INSERT OR REPLACE INTO system_configs(key,value) VALUES('daily_alerts',?)")
    .bind(JSON.stringify(limits))
    .run();
  return c.json({ success: true });
});
operations.put("/metrics", authAttemptBudget(3, 60, "cloud-usage"), async (c) => {
  if (!cloudReady(c.env)) return c.json({ success: false, error: "尚未配置用量读取" }, 400);
  try {
    if (await captureCloud(c.env)) await reportIncident(c.env, "usage");
    return c.json({ success: true });
  } catch {
    return c.json({ success: false, error: "读取失败，请检查用量令牌和资源配置" }, 503);
  }
});
operations.put("/move", authAttemptBudget(30, 60, "move"), async (c) => {
  const b = await c.req.json();
  try {
    await transfer(c.env, b.source, b.to, b.action, c.get("user")!.id);
    return c.json({ success: true });
  } catch (e) {
    return c.json(
      {
        success: false,
        error: e instanceof StorageError ? e.message : "迁移失败，原件未删除，请检查存储配置",
      },
      400,
    );
  }
});

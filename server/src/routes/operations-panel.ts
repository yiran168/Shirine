import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { requireReader, requireAdmin, matchReader } from "../core/middleware";
import { inventory } from "../core/desk";
import { captureCloud, cloudLimits, cloudReady, metricKeys, type CloudUsage } from "../core/cloud-metrics";
import { canEdit, canManage } from "../../../shared/workspace-access";
import { reportIncident } from "../core/operations";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { checkFriend } from "../core/friend-check";
import { scheduledStudio } from "../core/studio";
import { positiveId } from "../core/positive-id";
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
  queries.push(
    db
      .prepare(
        `SELECT 'media' kind,0 id,coalesce(m.display_name,nullif(s.original_name,''),s.key) title,s.key target
    FROM storage_media s LEFT JOIN media_names m ON m.object_id='object:'||s.key
    WHERE (substr(s.key,1,1)!='_' OR substr(s.key,1,9)='_storage/') AND instr(s.key,'_shirine-preview/')=0
    AND (instr(lower(m.display_name),lower(?)) OR instr(lower(s.original_name),lower(?)) OR instr(lower(s.key),lower(?)))
    ORDER BY s.uploaded DESC LIMIT 10`,
      )
      .bind(q, q, q),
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
  const [jobs, moves, usage, links, backup, uploads, automatic] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT * FROM (
      SELECT 'publish' task,kind,target_id id,due_at time,CASE WHEN issue='' THEN 'scheduled' WHEN issue='failed' THEN 'failed' ELSE 'changed' END state,version FROM publication_schedule
      UNION ALL SELECT action,kind,target_id,due,state,NULL FROM desk_jobs
      UNION ALL SELECT 'AI',kind,id,created_at,state,NULL FROM workbench_jobs
      UNION ALL SELECT 'report',task,week,created,status,NULL FROM studio_runs
      UNION ALL SELECT 'alert',category,count,last_at,delivery,NULL FROM site_incidents
    ) ORDER BY CASE WHEN state IN ('failed','due','changed') THEN 0 ELSE 1 END, time DESC LIMIT 60`),
    db.prepare(
      "SELECT m.source,m.destination,m.state,m.bytes,m.updated,s.progress FROM media_transfers m LEFT JOIN transfer_steps s ON s.source=m.source ORDER BY (m.state='copying') DESC,m.updated DESC LIMIT 100",
    ),
    db.prepare("SELECT day,payload,captured FROM cloud_usage ORDER BY day DESC LIMIT 7"),
    db.prepare(
      "SELECT f.id,f.name,x.page,x.picture,x.title,x.changed,x.checked FROM friends f LEFT JOIN friend_checks x ON x.friend_id=f.id AND x.version=f.updated_at WHERE f.accepted=1 ORDER BY f.id DESC LIMIT 500",
    ),
    db.prepare(
      "SELECT 'backup' task,'snapshot' kind,0 id,cast(value AS INTEGER) time,'verified' state FROM system_configs WHERE key='snapshot_verified'",
    ),
    db
      .prepare(
        `SELECT id,bucket,received,expires_at,lease_until>unixepoch() busy,json_extract(manifest,'$.name') name,
      json_array_length(manifest,'$.hashes') total FROM upload_sessions WHERE actor=? AND receipt IS NULL AND expires_at>unixepoch() ORDER BY expires_at DESC LIMIT 10`,
      )
      .bind(c.get("user")!.id),
    db.prepare("SELECT 1 FROM system_configs WHERE key='friend_checks_v1' AND value='1'"),
  ]);
  return c.json({
    success: true,
    data: {
      jobs: [...backup.results, ...jobs.results],
      uploads: uploads.results.map((u) => ({
        ...u,
        received: Number(u.received).toString(2).replace(/0/g, "").length,
      })),
      automatic: !!automatic.results.length,
      moves: moves.results,
      usage: usage.results,
      ready: cloudReady(c.env),
      limits: await cloudLimits(db),
      links: links.results,
    },
  });
});
operations.put("/friends/auto", async (c) => {
  const b = await c.req.json();
  if (typeof b.enabled !== "boolean") return c.json({ success: false }, 400);
  await c.env.DB.prepare("INSERT OR REPLACE INTO system_configs(key,value) VALUES('friend_checks_v1',?)")
    .bind(b.enabled ? "1" : "0")
    .run();
  return c.json({ success: true });
});
operations.put("/friends/:id", authAttemptBudget(60, 60, "friend-health"), async (c) => {
  const id = positiveId(c.req.param("id"));
  const result = id && (await checkFriend(c.env, id));
  return result
    ? c.json({ success: true, data: result })
    : c.json({ success: false, error: "友链不可用或已更新" }, 409);
});
operations.put("/control", authAttemptBudget(15, 60, "task-control"), async (c) => {
  const { task, kind, id, time, action, version } = await c.req.json();
  const db = c.env.DB,
    conflict = { success: false, error: "任务已变化或当前无法操作，请刷新核对" };
  if (task === "upload" && action === "cancel" && typeof id === "string") {
    const cancelled = await db
      .prepare(
        "UPDATE upload_sessions SET expires_at=unixepoch() WHERE id=? AND actor=? AND receipt IS NULL AND lease_until<=unixepoch() AND expires_at=? RETURNING id",
      )
      .bind(id, c.get("user")!.id, time)
      .first();
    return cancelled ? c.json({ success: true }) : c.json(conflict, 409);
  }
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(time) || typeof kind !== "string")
    return c.json(conflict, 400);
  if (task === "report" && action === "retry") {
    const status = await scheduledStudio(c.env, Math.floor(Date.now() / 1000), {
      task: kind,
      week: id,
      created: time,
    });
    if (!status) return c.json(conflict, 409);
    return status === "failed"
      ? c.json({ success: false, error: "执行失败，请检查模型设置和本月预算" }, 422)
      : c.json({ success: true });
  }
  if (task === "publish" && ["post", "moment"].includes(kind) && ["retry", "cancel"].includes(action)) {
    // Never clear an editorial hold. A reschedule can retain the same due time.
    if (typeof version !== "string" || !version) return c.json(conflict, 409);
    const sql =
      action === "retry"
        ? "UPDATE publication_schedule SET issue='' WHERE issue='failed' AND "
        : "DELETE FROM publication_schedule WHERE ";
    const result = await db
      .prepare(sql + "kind=? AND target_id=? AND due_at=? AND version=? RETURNING target_id")
      .bind(kind, id, time, version)
      .first();
    return result ? c.json({ success: true }) : c.json(conflict, 409);
  }
  if (["review", "hide"].includes(task) && action === "cancel") {
    const result = await db
      .prepare(
        "DELETE FROM desk_jobs WHERE kind=? AND target_id=? AND action=? AND due=? AND state IN ('scheduled','due','changed') RETURNING target_id",
      )
      .bind(kind, id, task, time)
      .first();
    return result ? c.json({ success: true }) : c.json(conflict, 409);
  }
  return c.json(conflict, 400);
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
    const result = await transfer(c.env, b.source, b.to, b.action, c.get("user")!.id);
    return c.json({ success: true, ...result });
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

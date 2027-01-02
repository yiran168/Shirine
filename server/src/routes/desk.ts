import { Hono } from "hono";
import { requireAdmin, requireEditor } from "../core/middleware";
import {resolveRepair} from "../core/audit-repair";
import { inspect, inventory, simulate } from "../core/desk";
import { positiveId } from "../core/positive-id";
import { contentKind } from "../core/content-lifecycle";
import type { Env, Variables } from "../types";
import { canManage } from "../../../shared/workspace-access";
export const desk = new Hono<{ Bindings: Env; Variables: Variables }>();
const bad = { success: false, error: "请检查输入或刷新后重试" };
const conflict = { success: false, error: "记录已变动，保留了另一窗口的版本" };
desk.use("*", requireEditor);
desk.get("/items", async (c) => {
  const q = c.req.query("q")?.trim().slice(0, 90) || "",
    offset = positiveId(c.req.query("offset")) || 0;
  const db = c.env.DB;
  const items = await db
    .prepare(
      `SELECT i.*,d.checked,d.issues,
    (SELECT group_concat(action||'|'||due||'|'||state) FROM desk_jobs j WHERE j.kind=i.kind AND j.target_id=i.id) jobs
    FROM (${inventory}) i LEFT JOIN desk_scans d ON d.kind=i.kind AND d.target_id=i.id
    WHERE (instr(lower(i.title),lower(?)) OR cast(i.id AS TEXT)=?) AND (?=0 OR (d.issues IS NOT NULL AND d.issues!='[]')) ORDER BY i.kind,i.id DESC LIMIT 21 OFFSET ?`,
    )
    .bind(q,q,Number(c.req.query("issues")==="1"),offset)
    .all();
  const enabled = !!(await db
    .prepare("SELECT 1 FROM system_configs WHERE key='desk_scan' AND value='1'")
    .first());
  return c.json({
    success: true,
    data: items.results.slice(0, 20),
    more: items.results.length > 20,
    enabled,
  });
});
desk.put("/auto", requireAdmin, async (c) => {
  const b = await c.req.json();
  if (typeof b.enabled !== "boolean") return c.json(bad, 400);
  await c.env.DB.prepare("INSERT OR REPLACE INTO system_configs(key,value) VALUES('desk_scan',?)")
    .bind(b.enabled ? "1" : "0")
    .run();
  return c.json({ success: true });
});
desk.put("/item/:kind/:id", async (c) => {
  const kind = c.req.param("kind"),
    id = positiveId(c.req.param("id")),
    b = await c.req.json();
  if (!id || !contentKind(kind)) return c.json(bad, 400);
  const db = c.env.DB,
    u = c.get("user")!;
  const found = await db
    .prepare(`SELECT draft,updated_at FROM (${inventory}) WHERE kind=? AND id=?`)
    .bind(kind, id)
    .first<{ draft: number; updated_at: number }>();
  if (!found) return c.json(bad, 404);
  if(b.action==="repair"&&canManage(u)){
    const key=await resolveRepair(c.env,c.req.url,kind,id,b.label);
    return key?c.json({success:true,data:key}):c.json({success:false,error:"没有找到唯一的站内图片，请重新巡检或在编辑器核对"},409);
  }
  if (b.action === "scan") {
    const report=await inspect(c.env,c.req.url,kind,id);
    return report?c.json({success:true,data:report.codes,details:report.details,scanned:report.scanned,more:report.more}):c.json(conflict,409);
  }
  if (
    b.action === "preview" &&
    (kind === "post" || kind === "album") &&
    ["guest", "member", "paid"].includes(b.viewer)
  ) {
    const result = await simulate(db, kind, id, b.viewer, b.verified === true);
    return result ? c.json({ success: true, data: result }) : c.json(bad, 404);
  }
  if (b.action === "hide" || b.action === "review") {
    if (b.due === null) {
      await db
        .prepare("DELETE FROM desk_jobs WHERE kind=? AND target_id=? AND action=? AND (actor=? OR ?=1)")
        .bind(kind, id, b.action, u.id, +canManage(u))
        .run();
    } else {
      if (
        !Number.isSafeInteger(b.due) ||
        b.due <= Date.now() / 1000 ||
        b.due > Date.now() / 1000 + 366 * 86400 ||
        found.updated_at !== b.version ||
        (b.action === "hide" && found.draft)
      )
        return c.json(bad, 400);
      const job = await db
        .prepare(
          `INSERT INTO desk_jobs(kind,target_id,action,due,actor,source_version) VALUES(?,?,?,?,?,?)
        ON CONFLICT(kind,target_id,action) DO UPDATE SET due=excluded.due,actor=excluded.actor,source_version=excluded.source_version,state='scheduled'
        WHERE desk_jobs.actor=excluded.actor OR ?=1 RETURNING due`,
        )
        .bind(kind, id, b.action, b.due, u.id, b.version, +canManage(u))
        .first();
      if (!job) return c.json(conflict, 409);
    }
    return c.json({ success: true });
  }
  return c.json(bad, 400);
});
desk.get("/jobs", async (c) => {
  const data = await c.env.DB.prepare(
    `SELECT j.kind,j.target_id id,j.action,j.due,j.state,i.title FROM desk_jobs j JOIN (${inventory}) i
    ON i.kind=j.kind AND i.id=j.target_id ORDER BY CASE state WHEN 'due' THEN 0 WHEN 'changed' THEN 1 WHEN 'scheduled' THEN 2 ELSE 3 END,due LIMIT 100`,
  ).all();
  return c.json({ success: true, data: data.results });
});
desk.all("/resume/:kind/:id", async (c) => {
  const { kind, id: raw } = c.req.param(),
    id = raw === "0" ? 0 : positiveId(raw),
    user = c.get("user")!;
  if ((kind !== "album" && kind !== "page") || id === null) return c.json(bad, 400);
  const key = [user.id, kind, id],
    db = c.env.DB,
    where = "user_id=? AND kind=? AND target_id=?";
  if (c.req.method === "GET") {
    const row = await db
      .prepare(
        "SELECT revision,payload,updated FROM desk_drafts WHERE " +
          where +
          " AND updated>unixepoch()-2592000",
      )
      .bind(...key)
      .first<{ revision: string; payload: string; updated: number }>();
    return c.json({ success: true, data: row ? { ...row, payload: JSON.parse(row.payload) } : null });
  }
  if (c.req.method !== "PUT") return c.json(bad, 405);
  const b = await c.req.json();
  if (typeof b.revision !== "string" || b.revision.length > 64) return c.json(bad, 400);
  if (b.discard === true) {
    await db
      .prepare("DELETE FROM desk_drafts WHERE " + where + " AND revision=?")
      .bind(...key, b.revision)
      .run();
    return c.json({ success: true });
  }
  const safe: Record<string, string | number> = {};
  const fields =
    kind === "album"
      ? ["title", "description", "cover", "coverFocus", "photosText", "layout", "tagsText", "slug"]
      : ["title", "content", "icon", "slug"];
  for (const field of fields) if (typeof b.payload?.[field] === "string") safe[field] = b.payload[field];
  if (kind === "album" && Number.isSafeInteger(b.payload?.columns)) safe.columns = b.payload.columns;
  const text = JSON.stringify(safe),
    revision = crypto.randomUUID();
  if (!Object.keys(safe).length || new TextEncoder().encode(text).length > 1200000) return c.json(bad, 400);
  const result = await db
    .prepare(
      `INSERT INTO desk_drafts(user_id,kind,target_id,revision,payload,updated)
    SELECT ?,?,?,?,?,unixepoch() WHERE ?='' OR EXISTS(SELECT 1 FROM desk_drafts WHERE ${where} AND revision=?)
    ON CONFLICT(user_id,kind,target_id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated=unixepoch()
    WHERE desk_drafts.revision=? OR desk_drafts.updated<=unixepoch()-2592000 RETURNING revision`,
    )
    .bind(...key, revision, text, b.revision, ...key, b.revision, b.revision)
    .first();
  return result ? c.json({ success: true, revision }) : c.json(conflict, 409);
});

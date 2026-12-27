import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { requireAdmin } from "../core/middleware";
import {
  archivePageSize,
  archivePartLimit,
  validArchiveKind,
  type Assessment,
} from "../../../shared/content-backup";
import { validateArchiveRecord, needsNewPassword } from "../core/archive-format";
import {
  archiveCheck,
  archivePage,
  assessRecord,
  restoreRecord,
  restoreTicket,
  verifiedPreview,
} from "../core/archive";
import { validAccessPassword } from "../../../shared/content-access";
import { positiveId } from "../core/positive-id";

export const archives = new Hono<{ Bindings: Env; Variables: Variables }>();
archives.use("*", requireAdmin);
const invalid = { success: false, error: "请检查备份格式和分批大小" };
archives.get("/", async c => {
  const kind = c.req.query("kind"),
    cursor = c.req.query("after");
  const after = cursor ? positiveId(cursor) : 0;
  if (!validArchiveKind(kind) || after === null) return c.json(invalid, 400);
  try {
    const data = await archivePage(c.env, c.req.url, kind, after);
    // Content files use stable proxy links. No temporary delivery signatures
    // in a download. Do not pass through the public presentation formatter.
    return c.body(JSON.stringify({ success: true, data }), 200, {
      "Content-Type": "application/vnd.shirine.archive+json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
  } catch (error) {
    if (error instanceof RangeError)
      return c.json({ success: false, error: "单条内容超出备份分卷上限，请拆分后重试" }, 413);
    return c.json({ success: false, error: "无法完整导出内容，请重试" }, 503);
  }
});
archives.post("/preview", async c => {
  const body = await c.req.json().catch(() => null);
  if (
    body?.version !== 1 ||
    !Array.isArray(body.records) ||
    !body.records.length ||
    body.records.length > archivePageSize ||
    new TextEncoder().encode(JSON.stringify(body.records)).length > archivePartLimit + 1024
  )
    return c.json(invalid, 400);
  const actor = c.get("user")!.id;
  const items: Assessment[] = [];
  const guard = await archiveCheck(c.env, c.req.url);
  for (const item of body.records) {
    if (!item || !validArchiveKind(item.kind) || !Number.isSafeInteger(item.id)) return c.json(invalid, 400);
    const { kind, id } = item;
    if (!validateArchiveRecord(item)) {
      items.push({ kind, id, status: "invalid", password: false });
      continue;
    }
    const status = await assessRecord(c.env.DB, item, guard(item));
    const ticket = ["ready", "missing", "protected"].includes(status)
      ? await restoreTicket(c.env, actor, item)
      : undefined;
    items.push({ kind, id, status, password: needsNewPassword(item), ticket });
  }
  return c.json({ success: true, data: { items } });
});
archives.post("/restore", async c => {
  const body = await c.req.json().catch(() => null);
  if (
    body?.version !== 1 ||
    !validateArchiveRecord(body.item) ||
    new TextEncoder().encode(JSON.stringify(body.item)).length > archivePartLimit
  )
    return c.json(invalid, 400);
  const item = body.item,
    actor = c.get("user")!.id;
  if (!(await verifiedPreview(c.env, actor, item, body.ticket)))
    return c.json({ success: false, error: "预检已过期或文件内容已变更，请重新预检" }, 409);
  const checks = (await archiveCheck(c.env, c.req.url))(item);
  const status = await assessRecord(c.env.DB, item, checks);
  if (status !== "ready" && status !== "protected") return c.json({ success: true, data: { status } });
  if (needsNewPassword(item) && (!validAccessPassword(body.password) || !body.password.trim()))
    return c.json({ success: true, data: { status: "protected" } });
  try {
    const saved = await restoreRecord(c.env.DB, actor, item, body.password, checks);
    return c.json({ success: true, data: { status: saved } });
  } catch {
    return c.json({ success: false, error: "恢复失败。原记录未被覆盖，请重新检查冲突。" }, 409);
  }
});

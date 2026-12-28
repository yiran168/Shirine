import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { digest, partLength, resumeFor, type Manifest } from "../../../shared/transfer";
import { matchReader, requireEditor } from "../core/middleware";
import { inBackground } from "../core/background";
import { storageAdapter, StorageError } from "../core/storage";
import { clearParts, finishUpload, stagingKey, uploadManifest, type UploadSession } from "../core/upload-session";

export const resumeRouter = new Hono<{ Bindings: Env; Variables: Variables }>();
resumeRouter.use("*", requireEditor, matchReader, async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
});

resumeRouter.onError((e, c) =>
  e instanceof StorageError
    ? c.json({ success: false, error: e.message }, e.status)
    : c.json({ success: false, error: "上传未完成，稍后重新选择原文件即可续传" }, 503),
);

resumeRouter.post("/", async c => {
  const input = await c.req.json().catch(() => null);
  const manifest = uploadManifest(input);
  if (
    !manifest ||
    typeof input.ticket !== "string" ||
    !/^[\da-f-]{36}$/.test(input.ticket) ||
    typeof input.storage !== "string" ||
    !/^[a-z0-9-]{1,48}$/.test(input.storage)
  )
    return c.json({ success: false, error: "请检查分片清单和目标存储桶" }, 400);
  const db = c.env.DB,
    actor = c.get("user")!.id;
  const { id: bucket } = await storageAdapter(c.env, input.storage);
  const data = JSON.stringify(manifest);
  const [, found] = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO upload_sessions(id,actor,bucket,ticket,manifest,expires_at)
      SELECT ?,?,?,?,?,unixepoch()+? WHERE
      (SELECT COUNT(*) FROM upload_sessions WHERE actor=? AND receipt IS NULL AND expires_at>unixepoch())<10`,
      )
      .bind(crypto.randomUUID(), actor, bucket, input.ticket, data, resumeFor, actor),
    db
      .prepare(`SELECT * FROM upload_sessions WHERE actor=? AND bucket=? AND ticket=? AND expires_at>unixepoch()`)
      .bind(actor, bucket, input.ticket),
  ]);
  const row = found.results[0] as UploadSession | undefined;
  if (!row) return c.json({ success: false, error: "进行中的任务较多，请先完成其他文件或稍后再试" }, 429);
  if (row.manifest !== data) return c.json({ success: false, error: "文件发生了变化，请重新选择" }, 409);
  if (row.receipt) return c.json(JSON.parse(row.receipt));
  return c.json({ success: true, id: row.id, received: row.received });
});

async function session(env: Env, actor: number, id: string) {
  return env.DB.prepare("SELECT * FROM upload_sessions WHERE id=? AND actor=? AND expires_at>unixepoch()")
    .bind(id, actor)
    .first<UploadSession>();
}

resumeRouter.post("/:id/finish", async c => {
  const row = await session(c.env, c.get("user")!.id, c.req.param("id"));
  if (!row) return c.json({ success: false, error: "上传任务不存在或已过期" }, 404);
  if (row.receipt) return c.json(JSON.parse(row.receipt));
  const { hashes }: Manifest = JSON.parse(row.manifest);
  if (row.received !== (1 << hashes.length) - 1)
    return c.json({ success: false, error: "还缺少分片，请补传" }, 409);
  const thumbnail = c.req.header("content-type")?.startsWith("multipart/form-data")
    ? (await c.req.parseBody()).thumbnail
    : undefined;
  const lease = crypto.randomUUID();
  const claim = await c.env.DB.prepare(
    `UPDATE upload_sessions SET lease=?,lease_until=unixepoch()+300
    WHERE id=? AND received=? AND receipt IS NULL AND lease_until<=unixepoch() AND expires_at>unixepoch()`,
  )
    .bind(lease, row.id, row.received)
    .run();
  if (!claim.meta.changes) return c.json({ success: false, error: "文件正在合并，稍后重试" }, 409);
  const result = await finishUpload(c.env, row, thumbnail, lease);
  await inBackground(c, clearParts(c.env, row));
  return c.json(result);
});

resumeRouter.post("/:id/:part", async c => {
  const row = await session(c.env, c.get("user")!.id, c.req.param("id"));
  if (!row) return c.json({ success: false, error: "上传任务不存在或已过期" }, 404);
  const index = Number(c.req.param("part"));
  const { size, hashes }: Manifest = JSON.parse(row.manifest);
  if (!Number.isSafeInteger(index) || index < 0 || index >= hashes.length)
    return c.json({ success: false, error: "分片编号错误" }, 400);
  if (row.receipt || row.received & (1 << index)) return c.json({ success: true });
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength !== partLength(size, index) || (await digest(bytes)) !== hashes[index])
    return c.json({ success: false, error: "分片校验失败，请使用原文件" }, 400);
  const bit = 1 << index;
  // Reserve the temporary key before PUT so a dropped response or a provider
  // timeout cannot orphan it. A single writer owns each session at a time.
  const lease = crypto.randomUUID(),
    db = c.env.DB;
  const claim = await db
    .prepare(
      `UPDATE upload_sessions SET staged=staged|?,lease=?,lease_until=unixepoch()+180
    WHERE id=? AND received&?=0 AND lease_until<=unixepoch() AND receipt IS NULL AND expires_at>unixepoch()`,
    )
    .bind(bit, lease, row.id, bit)
    .run();
  if (!claim.meta.changes) return c.json({ success: false, error: "分片正在写入，请稍后重试" }, 409);
  try {
    const { bucket } = await storageAdapter(c.env, row.bucket);
    const stored = await bucket.put(stagingKey(row.id, index), bytes, {
      httpMetadata: { contentType: "application/octet-stream" },
    });
    if (!stored) throw new StorageError("分片上传失败");
    const marked = await db
      .prepare("UPDATE upload_sessions SET received=received|?,lease='',lease_until=0 WHERE id=? AND lease=?")
      .bind(bit, row.id, lease)
      .run();
    if (!marked.meta.changes) throw new StorageError("分片超时，请重试");
  } catch (e) {
    await db
      .prepare("UPDATE upload_sessions SET lease='',lease_until=0 WHERE id=? AND lease=?")
      .bind(row.id, lease)
      .run();
    throw e;
  }
  return c.json({ success: true });
});

import type { Env } from "../types";
import {
  storageAdapter,
  storageObjectKey,
  mediaMimeType,
  parseStorageObjectKey,
  StorageError,
} from "./storage";
import { advanceTransfer,beginTransfer,checkTransfer,objectVersion } from "./transfer-steps";
import { reservedPreview } from "./thumbnails";

export const transferPrefix = "_shirine-preview/v1/transfer/";
const cap = 16 * 1024 * 1024;
export type Transfer = {
  source: string;
  destination: string;
  bytes: number;
  state: string;
  checksum: string;
};
function validate(source: string) {
  if (typeof source !== "string" || !source || source.length > 512) throw new StorageError("缺少文件", 400);
  const parsed = parseStorageObjectKey(source);
  if (
    reservedPreview(parsed.key) ||
    parsed.key.startsWith("_") ||
    /[\\?#\x00-\x1f]/.test(parsed.key) ||
    parsed.key.split("/").some((x) => !x || x === ".." || x === ".") ||
    !/^(image|audio)\//.test(mediaMimeType(parsed.key))
  )
    throw new StorageError("不支持此文件", 400);
  return parsed;
}
async function read(env: Env, id: string, key: string) {
  const { bucket } = await storageAdapter(env, id);
  const item = await bucket.get(key);
  if (!item?.body || !Number.isSafeInteger(item.size) || item.size < 1 || item.size > cap) {
    await item?.body?.cancel();
    throw new StorageError("原件不可用或超过 16 MiB", 400);
  }
  const data = new Uint8Array(item.size),
    reader = item.body.getReader();
  let at = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      if (at + result.value.length > item.size) throw new StorageError("长度不符", 400);
      data.set(result.value, at);
      at += result.value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (at !== item.size) throw new StorageError("文件不完整", 400);
  const checksum = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return { body: data.buffer, checksum };
}
export async function transfer(env: Env, source: string, to: string, action: string, actor: number) {
  const from = validate(source);
  const db = env.DB;
  const row = await db.prepare("SELECT * FROM media_transfers WHERE source=?").bind(source).first<Transfer>();
  if (action === "copy") {
    if (row || typeof to !== "string" || !to || to === from.id)
      throw new StorageError("需选择另一存储桶，不能重复迁移", 400);
    const target = await storageAdapter(env, to);
    const key = transferPrefix + crypto.randomUUID() + from.key.slice(from.key.lastIndexOf("."));
    const destination = storageObjectKey(to, key);
    const head=await objectVersion((await storageAdapter(env,from.id)).bucket,from.key);
    if(head&&head.bytes>cap)return beginTransfer(db,source,destination,actor,head.bytes,head.etag);
    const { body, checksum } = await read(env, from.id, from.key);
    const claimed = await db
      .prepare(
        "INSERT OR IGNORE INTO media_transfers(source,destination,state,bytes,checksum,actor) VALUES(?,?,'copying',?,?,?) RETURNING source",
      )
      .bind(source, destination, body.byteLength, checksum, actor)
      .first();
    if (!claimed) throw new StorageError("已有迁移任务", 400);
    try {
      await target.bucket.put(key, body, { httpMetadata: { contentType: mediaMimeType(key) } });
      if ((await read(env, to, key)).checksum !== checksum)
        throw new StorageError("副本校验失败，仍在使用原件");
      await db
        .prepare(
          "UPDATE media_transfers SET state='ready',updated=unixepoch() WHERE source=? AND destination=?",
        )
        .bind(source, destination)
        .run();
    } catch (e) {
      await db
        .prepare("UPDATE media_transfers SET state='failed' WHERE source=? AND destination=?")
        .bind(source, destination)
        .run();
      throw e;
    }
    return;
  }
  if (!row) throw new StorageError("迁移记录不存在", 400);
  const dest = parseStorageObjectKey(row.destination);
  if (!dest.key.startsWith(transferPrefix)) throw new StorageError("无效的迁移记录", 400);
  if(row.checksum==="parts"&&(action==="resume"||action==="remove"&&["copying","removing"].includes(row.state)))return advanceTransfer(env,row,action==="remove");
  if (action === "remove" && row.state !== "active") {
    const locked = await db
      .prepare(
        `UPDATE media_transfers SET state='removing',updated=unixepoch()
      WHERE source=? AND destination=? AND (state IN ('ready','failed') OR (state IN ('copying','removing') AND updated<unixepoch()-1800)) RETURNING source`,
      )
      .bind(source, row.destination)
      .first();
    if (!locked) throw new StorageError("任务处理中，请稍后重试", 400);
    const { bucket } = await storageAdapter(env, dest.id);
    await bucket.delete(dest.key);
    await db
      .prepare("DELETE FROM media_transfers WHERE source=? AND destination=? AND state='removing'")
      .bind(source, row.destination)
      .run();
    return;
  }
  if ((action !== "activate" || row.state !== "ready") && (action !== "revert" || row.state !== "active"))
    throw new StorageError("请刷新任务状态", 400);
  const check = action === "activate" ? dest : from;
  if(row.checksum==="parts"){
    await checkTransfer(env,row,true);
    if(action==="activate")await checkTransfer(env,row,false);
  }else if ((await read(env, check.id, check.key)).checksum !== row.checksum)
    throw new StorageError("内容已变化，未切换", 400);
  const done = await db
    .prepare(
      "UPDATE media_transfers SET state=?,updated=unixepoch(),actor=? WHERE source=? AND destination=? AND state=? RETURNING source",
    )
    .bind(action === "activate" ? "active" : "ready", actor, source, row.destination, row.state)
    .first();
  if (!done) throw new StorageError("任务已变更", 400);
}

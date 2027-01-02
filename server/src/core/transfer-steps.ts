import type { Env } from "../types";
import { mediaMimeType, parseStorageObjectKey, storageAdapter, StorageError } from "./storage";
import type { Transfer } from "./media-transfer";

const chunk = 8 * 1024 * 1024;
type Bucket = Awaited<ReturnType<typeof storageAdapter>>["bucket"];
type Checkpoint = {
  original: string;
  copy?: string;
  upload?: string;
  parts: (R2UploadedPart & { hash: string })[];
  checked: number;
};
type Step = { checkpoint: string; progress: number };
const invalid = () => new StorageError("原件或副本版本发生变化，未切换访问，请重新迁移", 400);
export async function objectVersion(bucket: Bucket, key: string) {
  const obj = await bucket.head(key);
  if (!obj) return;
  const bytes = obj instanceof Response ? Number(obj.headers.get("content-length")) : obj.size;
  const etag = obj instanceof Response ? obj.headers.get("etag") : obj.httpEtag;
  return { bytes, etag: etag || "" };
}
export async function beginTransfer(
  db: D1Database,
  source: string,
  dest: string,
  actor: number,
  size: number,
  etag: string,
) {
  if (!etag || !Number.isSafeInteger(size) || size > 1024 ** 3)
    throw new StorageError("分片迁移需要稳定的文件版本，单个文件上限为 1 GiB", 400);
  const checkpoint: Checkpoint = { original: etag, parts: [], checked: 0 };
  const [claim] = await db.batch([
    db
      .prepare(
        "INSERT OR IGNORE INTO media_transfers(source,destination,state,bytes,checksum,actor) VALUES(?,?,'copying',?,'parts',?)",
      )
      .bind(source, dest, size, actor),
    db
      .prepare("INSERT INTO transfer_steps(source,checkpoint) SELECT ?,? WHERE changes()=1")
      .bind(source, JSON.stringify(checkpoint)),
  ]);
  if (!claim.meta.changes) throw new StorageError("已有迁移任务", 400);
  return { more: true, progress: 0 };
}

async function readChunk(bucket: Bucket, key: string, bytes: number, part: number, etag: string) {
  const offset = part * chunk,
    end = Math.min(bytes, offset + chunk);
  const obj = await bucket.get(key, { range: new Headers({ Range: "bytes=" + offset + "-" + (end - 1) }) });
  if (
    !obj?.body ||
    obj.size !== bytes ||
    obj.httpEtag !== etag ||
    !obj.range ||
    !("offset" in obj.range) ||
    obj.range.offset !== offset ||
    obj.range.length !== end - offset
  ) {
    await obj?.body?.cancel();
    throw invalid();
  }
  const data = new Uint8Array(end - offset),
    reader = obj.body.getReader();
  let at = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > data.length) throw invalid();
      data.set(value, at);
      at += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (at !== data.length) throw invalid();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  return { hash, body: data.buffer };
}

export async function checkTransfer(env: Env, row: Transfer, original: boolean) {
  const step = await env.DB.prepare("SELECT checkpoint FROM transfer_steps WHERE source=?")
    .bind(row.source)
    .first<Step>();
  if (!step) throw invalid();
  const point = JSON.parse(step.checkpoint) as Checkpoint;
  const { id, key } = parseStorageObjectKey(original ? row.source : row.destination);
  const meta = await objectVersion((await storageAdapter(env, id)).bucket, key);
  if (
    !meta ||
    meta.bytes !== row.bytes ||
    !meta.etag ||
    meta.etag !== (original ? point.original : point.copy)
  )
    throw invalid();
}

// Exactly one range per call. Acquire a short lease, then durably record its
// part number, ETag and digest before the next call can proceed.
export async function advanceTransfer(env: Env, row: Transfer, remove: boolean) {
  const db = env.DB,
    { source, destination, bytes } = row;
  const lock = crypto.randomUUID();
  const step = await db
    .prepare(
      `UPDATE transfer_steps SET lease=?,lease_until=unixepoch()+240
    WHERE source=? AND lease_until<unixepoch() AND EXISTS(SELECT 1 FROM media_transfers WHERE source=? AND destination=?
    AND (state='copying' OR (?=1 AND state='removing'))) RETURNING checkpoint,progress`,
    )
    .bind(lock, source, source, destination, Number(remove))
    .first<Step>();
  if (!step) throw new StorageError("任务在处理中或状态已更新，请刷新", 400);
  const point: Checkpoint = JSON.parse(step.checkpoint);
  const from = parseStorageObjectKey(source),
    dest = parseStorageObjectKey(destination);
  try {
    const target = (await storageAdapter(env, dest.id)).bucket;
    if (remove) {
      const claimed = await db
        .prepare(
          "UPDATE media_transfers SET state='removing' WHERE source=? AND destination=? AND state IN ('copying','removing') RETURNING source",
        )
        .bind(source, destination)
        .first();
      if (!claimed) throw invalid();
      if (point.upload && !point.copy) {
        try {
          await target.resumeMultipartUpload(dest.key, point.upload).abort();
        } catch (e) {
          if (!(e instanceof Error && /NoSuchUpload|10024|does not exist/i.test(e.message))) throw e;
        }
      }
      await target.delete(dest.key);
      await db
        .prepare("DELETE FROM media_transfers WHERE source=? AND destination=? AND state='removing'")
        .bind(source, destination)
        .run();
      return;
    }
    const origin = (await storageAdapter(env, from.id)).bucket;
    const count = Math.ceil(bytes / chunk);
    if (!point.upload) {
      const upload = await target.createMultipartUpload(dest.key, {
        httpMetadata: { contentType: mediaMimeType(dest.key) },
      });
      point.upload = upload.uploadId;
      const saved = await db
        .prepare("UPDATE transfer_steps SET checkpoint=? WHERE source=? AND lease=?")
        .bind(JSON.stringify(point), source, lock)
        .run();
      if (!saved.meta.changes) {
        await upload.abort();
        throw invalid();
      }
    }
    const upload = target.resumeMultipartUpload(dest.key, point.upload);
    if (point.parts.length < count) {
      const index = point.parts.length;
      const { body, hash } = await readChunk(origin, from.key, bytes, index, point.original);
      const part = await upload.uploadPart(index + 1, body);
      point.parts.push({ partNumber: index + 1, etag: part.etag, hash });
    } else if (!point.copy) {
      // If the completion response was lost, verify the existing random-key
      // copy from the beginning instead of trying to re-upload all parts.
      let existing = await objectVersion(target, dest.key);
      if (!existing) {
        await upload.complete(point.parts.map(({ partNumber, etag }) => ({ partNumber, etag })));
        existing = await objectVersion(target, dest.key);
      }
      if (!existing?.etag || existing.bytes !== bytes) throw invalid();
      point.copy = existing.etag;
    } else {
      const part = await readChunk(target, dest.key, bytes, point.checked, point.copy);
      if (point.parts[point.checked]?.hash !== part.hash) throw invalid();
      point.checked++;
    }
    const done = point.checked === count;
    const progress = Math.floor(
      ((point.parts.length + Number(!!point.copy) + point.checked) * 100) / (2 * count + 1),
    );
    if (done) await checkTransfer(env, row, true);
    const [saved, updated] = await db.batch([
      db
        .prepare("UPDATE transfer_steps SET checkpoint=?,progress=? WHERE source=? AND lease=?")
        .bind(JSON.stringify(point), progress, source, lock),
      db
        .prepare(
          "UPDATE media_transfers SET updated=unixepoch(),state=? WHERE source=? AND destination=? AND state='copying' AND changes()=1",
        )
        .bind(done ? "ready" : "copying", source, destination),
    ]);
    if (!saved.meta.changes || !updated.meta.changes) throw invalid();
    return { more: !done, progress };
  } finally {
    await db
      .prepare("UPDATE transfer_steps SET lease='',lease_until=0 WHERE source=? AND lease=?")
      .bind(source, lock)
      .run();
  }
}

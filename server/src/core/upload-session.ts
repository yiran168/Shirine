import { audioSizeLimit, streamAudioAt } from "../../../shared/audio-format";
import { imageLimit } from "../../../shared/image-type";
import { partBytes, partCount, partLength, digest, type Manifest } from "../../../shared/transfer";
import type { Env } from "../types";
import { streamAudio } from "./audio-stream";
import { prepareMedia, permittedUpload } from "./media-payload";
import { storageAdapter, storageObjectKey, StorageError } from "./storage";
import { savePreview, stagingPrefix } from "./thumbnails";

export type UploadSession = {
  id: string;
  actor: number;
  bucket: string;
  manifest: string;
  received: number;
  staged: number;
  receipt: string | null;
};
type Adapter = Awaited<ReturnType<typeof storageAdapter>>;
export const stagingKey = (id: string, n: number) => stagingPrefix + id + "/" + n;

export function uploadManifest(input: unknown): Manifest | undefined {
  if (!input || typeof input !== "object") return;
  const { name, type, size, hashes } = input as Manifest;
  if (
    typeof name !== "string" ||
    name.length > 255 ||
    !name ||
    /[\\/\x00-\x1f\x7f]/.test(name) ||
    typeof type !== "string" ||
    !permittedUpload(type, name) ||
    !Number.isSafeInteger(size) ||
    size < partBytes ||
    size > (type.startsWith("audio/") ? audioSizeLimit : imageLimit) ||
    !Array.isArray(hashes) ||
    hashes.length !== partCount(size) ||
    hashes.some(hash => typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
  )
    return;
  return { name, type, size, hashes };
}

class IncompletePart extends StorageError {
  constructor(readonly index: number) {
    super("分片缺失或已损坏，重新选择同一文件即可补传", 400);
  }
}

async function readPart(adapter: Adapter, id: string, index: number, manifest: Manifest) {
  const source = await adapter.bucket.get(stagingKey(id, index));
  const expected = partLength(manifest.size, index);
  if (!source?.body) throw new IncompletePart(index);
  const reader = source.body.getReader();
  const bytes = new Uint8Array(expected);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > expected) throw new IncompletePart(index);
      bytes.set(value, offset);
      offset += value.length;
    }
    if (offset !== expected || (await digest(bytes.buffer)) !== manifest.hashes[index])
      throw new IncompletePart(index);
    return bytes;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function finishUpload(env: Env, row: UploadSession, thumbnail: unknown, lease: string) {
  const manifest: Manifest = JSON.parse(row.manifest);
  const { name, type, size, hashes } = manifest;
  let lost = -1;
  async function assemble() {
    const adapter = await storageAdapter(env, row.bucket);
    const read = async (index: number) => {
      try {
        return await readPart(adapter, row.id, index, manifest);
      } catch (e) {
        if (e instanceof IncompletePart) lost = index;
        throw e;
      }
    };
    // A retry after a lost commit response always uses the same final key.
    if (type.startsWith("audio/") && size >= streamAudioAt) {
      if (thumbnail !== undefined) throw new StorageError("音频不支持缩略图", 400);
      let next = 0;
      const stream = new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            if (next >= hashes.length) return controller.close();
            controller.enqueue(await read(next++));
          },
        },
        { highWaterMark: 0 },
      );
      return streamAudio(env, stream, size, type, name, row.bucket, row.id);
    }
    const bytes = new Uint8Array(size);
    for (let i = 0; i < hashes.length; i++) bytes.set(await read(i), i * partBytes);
    const payload = await prepareMedia(bytes.buffer, type, name, thumbnail);
    const { fileBuffer, mime, originalName, preview } = payload;
    const raw = payload.keyFor(row.id),
      key = storageObjectKey(adapter.id, raw);
    const stored = await adapter.bucket.put(raw, fileBuffer, {
      httpMetadata: { contentType: mime },
      customMetadata: { originalName },
    });
    if (!stored) throw new StorageError("上传失败，请重试");
    await indexOriginals(env,[{key,originalName,uploaded:stored.uploaded.toISOString()}]);
    const savedPreview = preview ? await savePreview(env, adapter, key, preview) : undefined;
    return {
      success: true,
      key,
      url: "/api/blob/" + key,
      size: fileBuffer.byteLength,
      type: mime,
      originalName,
      thumbnail: savedPreview,
      thumbnailBytes: savedPreview ? preview?.byteLength : undefined,
      uploaded: stored.uploaded.toISOString(),
    };
  }
  try {
    const receipt = await assemble();
    const result = await env.DB.prepare(
      `UPDATE upload_sessions SET receipt=?,lease='',lease_until=0
      WHERE id=? AND lease=? AND receipt IS NULL`,
    )
      .bind(JSON.stringify(receipt), row.id, lease)
      .run();
    if (!result.meta.changes) throw new StorageError("提交超时，请重试");
    return receipt;
  } catch (e) {
    await env.DB.prepare(
      "UPDATE upload_sessions SET received=received&?,lease='',lease_until=0 WHERE id=? AND lease=?",
    )
      .bind(lost < 0 ? -1 : ~(1 << lost), row.id, lease)
      .run();
    if (lost >= 0) throw new IncompletePart(lost);
    throw e;
  }
}

export async function clearParts(env: Env, row: UploadSession) {
  if (!row.staged) return;
  const adapter = await storageAdapter(env, row.bucket);
  const pending: number[] = [];
  for (let i = 0; i < partCount(audioSizeLimit); i++) if (row.staged & (1 << i)) pending.push(i);
  for (let i = 0; i < pending.length; i += 3)
    await Promise.all(pending.slice(i, i + 3).map(n => adapter.bucket.delete(stagingKey(row.id, n))));
  await env.DB.prepare("UPDATE upload_sessions SET staged=0 WHERE id=?").bind(row.id).run();
}

// One bounded sweep per tick. A failed delete is retried later. Do not discard
// the only record of the temporary keys or block other expired sessions.
export async function sweepUploads(env: Env) {
  const db = env.DB;
  await db
    .prepare("DELETE FROM upload_sessions WHERE expires_at<=unixepoch() AND lease_until<=unixepoch() AND staged=0")
    .run();
  const row = await db
    .prepare(
      `UPDATE upload_sessions SET lease_until=unixepoch()+300,lease='sweep'
    WHERE id=(SELECT id FROM upload_sessions WHERE staged!=0 AND lease_until<=unixepoch() AND
      (expires_at<=unixepoch() OR (receipt IS NOT NULL AND expires_at<unixepoch()+86100))
      ORDER BY expires_at LIMIT 1) RETURNING *`,
    )
    .first<UploadSession>();
  if (!row) return;
  try {
    await clearParts(env, row);
    await db.prepare("UPDATE upload_sessions SET lease_until=0,lease='' WHERE id=?").bind(row.id).run();
  } catch (e) {
    await db.prepare("UPDATE upload_sessions SET lease_until=unixepoch()+3600 WHERE id=?").bind(row.id).run();
    throw e;
  }
}

import { indexOriginals } from "./media-names";

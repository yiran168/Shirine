import type { Env } from "../types";
import { encodeMediaKey, mediaKeyFromUrl } from "./media-access";
import { parseStorageObjectKey, storageAdapter, storageObjectKey } from "./storage";

const prefix = "_shirine-preview/v1/";
export const stagingPrefix = prefix + "staging/";
export const reservedPreview = (key: string) => key.startsWith(prefix);
export type Preview = { preview_key: string; byte_size: number };
type Row = Preview & { object_key: string };

export function previewUrl(row?: Preview) {
  return row ? "/api/blob/" + encodeMediaKey(row.preview_key) : undefined;
}

export async function previewMap(env: Env, keys: string[]) {
  const map = new Map<string, Preview>();
  const unique = [...new Set(keys)];
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    const result = await env.DB.prepare(
      "SELECT object_key,preview_key,byte_size FROM media_thumbnails WHERE object_key IN (" +
      batch.map(() => "?").join(",") + ")",
    ).bind(...batch).all<Row>();
    for (const row of result.results) map.set(row.object_key, row);
  }
  return map;
}

export async function albumPreviews(env: Env, sources: string[]) {
  const keys = sources.map(src => mediaKeyFromUrl(src, [], []) || "");
  const map = await previewMap(env, keys.filter(Boolean));
  return keys.map(key => previewUrl(map.get(key)));
}

/** Only the exact originating object can confer read access to a variant. */
export async function previewParent(env: Env, key: string) {
  const dest = parseStorageObjectKey(key);
  if (!reservedPreview(dest.key)) return key;
  if (dest.key.startsWith(stagingPrefix)) return null;
  const row = await env.DB.prepare("SELECT object_key FROM media_thumbnails WHERE preview_key=?")
    .bind(key).first<{ object_key: string }>();
  if (!row) return null;
  const parent = parseStorageObjectKey(row.object_key);
  if (parent.id !== dest.id || reservedPreview(parent.key) || !parent.key.startsWith("uploads/")) return null;
  return row.object_key;
}

type Adapter = Awaited<ReturnType<typeof storageAdapter>>;
export async function savePreview(env: Env, adapter: Adapter, key: string, bytes: ArrayBuffer) {
  const raw = prefix + crypto.randomUUID() + ".webp";
  const preview = storageObjectKey(adapter.id, raw);
  try {
    const result = await adapter.bucket.put(raw, bytes, { httpMetadata: { contentType: "image/webp" }, customMetadata: {} });
    if (!result) return;
    await env.DB.prepare("INSERT INTO media_thumbnails(object_key,preview_key,byte_size) VALUES(?,?,?)")
      .bind(key, preview, bytes.byteLength).run();
    return previewUrl({ preview_key: preview, byte_size: bytes.byteLength });
  } catch {
    // A preview is optional. Never report a successful original upload as failed.
    await adapter.bucket.delete(raw).catch(() => {});
    return;
  }
}

export async function removePreview(env: Env, adapter: Adapter, key: string) {
  const row = (await previewMap(env, [key])).get(key);
  if (!row) return;
  const preview = parseStorageObjectKey(row.preview_key);
  if (preview.id !== adapter.id || !reservedPreview(preview.key)) throw new Error("Invalid preview mapping");
  await adapter.bucket.delete(preview.key);
  await env.DB.prepare("DELETE FROM media_thumbnails WHERE object_key=? AND preview_key=?").bind(key, row.preview_key).run();
}

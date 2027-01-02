import { reservedPreview } from "./thumbnails";
import catalog from "../../../shared/media-presets.json";
import type { Env } from "../types";
import { parseStorageObjectKey, storageAdapter, StorageError } from "./storage";

// Bucket keys include the channel for S3. Presets have a separate namespace,
// so a bucket object named "audio/Ehe.wav" can never rename the bundled clip.
const presets = new Set(catalog.map(row => String(row[0])));
const identity = (key: string, preset: boolean) => (preset ? "preset:" : "object:") + key;

// Older R2 objects enter the search index on the first library visit.
// Search indexing must never turn a successful upload into a failed upload.
export async function indexOriginals(env:Env,rows:{key:string;originalName:string;uploaded:string}[]){
  const r2=rows.filter(row=>!row.key.startsWith("_")&&row.key.length<=512);
  if(!r2.length)return;
  await env.DB.prepare(`INSERT OR IGNORE INTO storage_media(key,original_name,uploaded)
    SELECT value->>'$.key',value->>'$.originalName',value->>'$.uploaded' FROM json_each(?)`)
    .bind(JSON.stringify(r2.map(r=>({key:r.key,originalName:r.originalName.slice(0,180),uploaded:r.uploaded})))).run().catch(()=>{});
}
export async function mediaNames(env: Env, keys: string[], preset = false) {
  if (!keys.length) return new Map<string, string>();
  const ids = keys.map(key => identity(key, preset));
  const names = new Map<string, string>();
  for (let start=0;start<ids.length;start+=100) {
    const page=ids.slice(start,start+100);
    const rows = await env.DB.prepare(
      "SELECT object_id,display_name FROM media_names WHERE object_id IN (" + page.map(() => "?").join(",") + ")",
    ).bind(...page).all<{ object_id: string; display_name: string }>();
    for (const row of rows.results) names.set(row.object_id.slice(identity("",preset).length),row.display_name);
  }
  return names;
}

export async function presetNames(env: Env) {
  return Object.fromEntries(await mediaNames(env, [...presets], true));
}

type Change = { key: string; preset: boolean; name: string; previous: string };

function validChange(change: unknown): change is Change {
  if (!change || typeof change !== "object") return false;
  const { key, name, previous, preset } = change as Change;
  return typeof key === "string" && key.length > 0 && key.length <= 1100 &&
    !/[\x00-\x1F\x7F]/.test(key) && typeof preset === "boolean" &&
    (!preset || presets.has(key)) &&
    typeof previous === "string" && previous.length <= 240 &&
    typeof name === "string" && name.length <= 240 && Array.from(name.trim()).length <= 120 &&
    !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]|(?:\/api\/(?:upload\/)?blob\/|https?:\/\/)/i.test(name);
}

export async function renameMedia(env: Env, input: unknown) {
  if (!validChange(input)) throw new StorageError("文件或显示名称无效，请输入 120 个字符以内的名称", 400);
  const { key, preset, previous } = input;
  const name = input.name.trim();
  if (!preset) {
    const target = parseStorageObjectKey(key);
    if (reservedPreview(target.key)) throw new StorageError("请通过原图管理缩略图", 400);
    const { bucket } = await storageAdapter(env, target.id);
    if (!await bucket.head(target.key)) throw new StorageError("文件已不存在，请刷新媒体库", 400);
  }
  const id = identity(key, preset);
  // Compare-and-set in one statement. A stale editor must never silently
  // replace another editor's newer name, including during a legacy import.
  const change = !name
    ? env.DB.prepare("DELETE FROM media_names WHERE object_id=? AND display_name=?").bind(id, previous)
    : previous
      ? env.DB.prepare("UPDATE media_names SET display_name=? WHERE object_id=? AND display_name=?").bind(name, id, previous)
      : env.DB.prepare("INSERT OR IGNORE INTO media_names(object_id,display_name) VALUES(?,?)").bind(id, name);
  const result = await change.run();
  if (!result.meta.changes) {
    const current = (await mediaNames(env, [key], preset)).get(key) ?? "";
    return { name: current, conflict: current !== name };
  }
  return { name, conflict: false };
}

export async function forgetMediaName(env: Env, key: string) {
  await env.DB.batch([env.DB.prepare("DELETE FROM media_names WHERE object_id=?").bind(identity(key, false)),
    env.DB.prepare("DELETE FROM storage_media WHERE key=?").bind(key)]);
}

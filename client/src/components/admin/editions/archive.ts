import {
  archiveKinds,
  validArchiveKind,
  archivePageSize,
  archivePartLimit,
  recordKey,
  type Archive,
  type ArchiveRecord,
  type InventoryItem,
  type Assessment,
  type ReviewBatch,
} from "../../../../../shared/content-backup";
import { validStorageConfig, type StorageConfig } from "@services/storage";
import { mediaListPath } from "@services/media";
import type { EditionClient } from "./edition-api";
import type { MediaFile } from "@utils/media-library";

const limit = 128 * 1024 * 1024;
const encoder = new TextEncoder();
const size = (data: unknown) => encoder.encode(JSON.stringify(data)).length;
const empty = (created: number): Archive => ({
  format: "Shirine",
  version: 1,
  created,
  records: [],
  inventory: [],
  incomplete: [],
  buckets: [],
});

export async function buildArchive(
  { edition, request }: EditionClient,
  inventory: boolean,
  signal: AbortSignal,
  progress: (stage: string, n: number) => void,
) {
  const created = Date.now();
  let file = empty(created),
    bytes = 0,
    count = 0;
  const files: Blob[] = [],
    incomplete: string[] = [];
  function flush() {
    incomplete.push(...file.incomplete);
    files.push(new Blob([JSON.stringify(file)], { type: "application/json" }));
    file = empty(created);
    bytes = 0;
  }
  function room(item: unknown) {
    const n = size(item) + 1;
    if (n > archivePartLimit) throw new RangeError();
    if (bytes + n > limit - 4096) flush();
    bytes += n;
  }
  for (const kind of archiveKinds) {
    let after = 0;
    do {
      signal.throwIfAborted();
      const reply = await edition<{ records: ArchiveRecord[]; after: number | null }>(
        "backup?kind=" + kind + (after ? "&after=" + after : ""),
        undefined,
        "GET",
        signal,
      );
      if (!reply.success || !reply.data) throw new Error(reply.error);
      for (const record of reply.data.records) {
        room(record);
        file.records.push(record);
        count++;
      }
      progress(kind, count);
      const next = reply.data.after;
      if (next === null) break;
      if (!Number.isSafeInteger(next) || next <= after) throw new Error();
      after = next;
    } while (true);
  }
  if (inventory) {
    const { success, data: config } = await request<StorageConfig>("/storage", { signal });
    if (!success || !validStorageConfig(config)) throw new Error();
    const keys = [...(config.r2Available ? ["r2"] : []), ...config.channels.map(c => c.id)];
    let total = 0;
    for (const storage of keys) {
      const visited = new Set<string>();
      let cursor: string | undefined;
      do {
        signal.throwIfAborted();
        const result = await request(mediaListPath(cursor, storage), { signal });
        if (result.code === "ACCESS_CHANGED" || result.httpStatus === 401 || result.httpStatus === 403)
          throw new Error(result.error);
        if (!file.buckets.includes(storage)) file.buckets.push(storage);
        if (!result.success || !Array.isArray(result.objects)) {
          file.incomplete.push(storage);
          break;
        }
        for (const media of result.objects as MediaFile[]) {
          const item: InventoryItem = {
            storage,
            key: media.key,
            size: media.size,
            uploaded: media.uploaded,
            name: media.originalName || "",
            displayName: media.displayName || "",
          };
          room(item);
          if (!file.buckets.includes(storage)) file.buckets.push(storage);
          file.inventory.push(item);
          total++;
        }
        progress("inventory", total);
        cursor = result.cursor || undefined;
        if (cursor && visited.has(cursor)) throw new Error();
        if (cursor) visited.add(cursor);
      } while (cursor);
    }
  }
  signal.throwIfAborted();
  flush();
  return { files, incomplete, created, count };
}

export async function readArchive(raw: File) {
  if (raw.size > limit) throw new RangeError();
  const file: Archive = JSON.parse(await raw.text());
  if (
    file?.format !== "Shirine" ||
    file.version !== 1 ||
    !Array.isArray(file.records) ||
    !Array.isArray(file.inventory) ||
    !Number.isFinite(file.created) ||
    !Array.isArray(file.incomplete) ||
    !file.incomplete.every(s => typeof s === "string")
  )
    throw new TypeError();
  const seen = new Set<string>();
  for (const row of file.records) {
    if (
      !row ||
      !validArchiveKind(row.kind) ||
      !Number.isSafeInteger(row.id) ||
      !row.record ||
      typeof row.record !== "object" ||
      seen.has(recordKey(row))
    )
      throw new TypeError();
    seen.add(recordKey(row));
  }
  file.records.sort((a, b) => archiveKinds.indexOf(a.kind) - archiveKinds.indexOf(b.kind));
  return file;
}
export async function previewRecords(
  { edition }: EditionClient,
  records: ArchiveRecord[],
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const result: Assessment[] = [];
  let batch: ArchiveRecord[] = [],
    bytes = 0;
  async function verify() {
    signal.throwIfAborted();
    const r = await edition<ReviewBatch>("backup/preview", { version: 1, records: batch }, "POST", signal);
    if (
      !r.success ||
      !r.data ||
      r.data.items.length !== batch.length ||
      !r.data.items.every((item, index) => recordKey(item) === recordKey(batch[index]))
    )
      throw new Error(r.error);
    result.push(...r.data.items);
    progress(result.length);
    batch = [];
    bytes = 0;
  }
  for (const record of records) {
    const n = size(record);
    if (n > archivePartLimit) throw new RangeError();
    if (batch.length && (batch.length >= archivePageSize || bytes + n > archivePartLimit)) await verify();
    batch.push(record);
    bytes += n;
  }
  if (batch.length) await verify();
  return result;
}

import { audioSizeLimit, audioTypes, validateAudioMagicBytes } from "../../../shared/audio-format";
import type { Env } from "../types";
import { storageAdapter, storageObjectKey, StorageError } from "./storage";

type Reader = ReadableStreamDefaultReader<Uint8Array>;

async function readHeader(reader: Reader, size: number) {
  // Accept split header chunks, without copying the rest of the audio.
  const head = new Uint8Array(Math.min(16, size));
  const first: Uint8Array[] = [];
  let n = 0;
  while (n < head.length) {
    const next = await reader.read();
    if (next.done) throw new StorageError("音频文件不完整", 400);
    const chunk = next.value;
    if (!chunk.length) continue;
    if (n + chunk.length > size) throw new StorageError("音频大小不匹配", 400);
    first.push(chunk);
    head.set(chunk.subarray(0, head.length - n), n);
    n += chunk.length;
  }
  return { first, head };
}

function boundedAudio(reader: Reader, first: Uint8Array[], size: number) {
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = first.length ? first.shift() : (await reader.read()).value;
      if (!chunk) {
        if (sent !== size) throw new StorageError("音频文件不完整", 400);
        controller.close();
        return;
      }
      sent += chunk.byteLength;
      if (sent > size) throw new StorageError("音频大小不匹配", 400);
      controller.enqueue(chunk);
    },
    cancel: reason => reader.cancel(reason),
  });
}

export function audioLength(request: Request) {
  const header = request.headers.get("Content-Length");
  const declared = request.headers.get("X-Shirine-Size") ?? header ?? "";
  if (!/^[1-9]\d{0,7}$/.test(declared) || Number(declared) > audioSizeLimit ||
      (header !== null && Number(header) !== Number(declared))) return 0;
  return Number(declared);
}

export async function streamAudio(env: Env, body: ReadableStream<Uint8Array>, size: number,
  mime: string, filename: string, storage?: string, uploadId: string = crypto.randomUUID()) {
  if (!Object.hasOwn(audioTypes, mime) || !Number.isSafeInteger(size) || size < 4 || size > audioSizeLimit)
    throw new StorageError("请检查音频格式与文件大小", 400);
  const reader = body.getReader();
  try {
    const { head, first } = await readHeader(reader, size);
    if (!validateAudioMagicBytes(head.buffer, mime)) throw new StorageError("音频数据无效或与格式不符，请重新导出", 400);
    const adapter = await storageAdapter(env, storage);
    const ext = audioTypes[mime];
    const rawKey = "audio/" + uploadId + "." + ext;
    const key = storageObjectKey(adapter.id, rawKey);
    const originalName = (filename.split(/[\\/]/).pop() || "").replace(/[\x00-\x1f\x7f]/g, "")
      .slice(0, 200).replace(/[\uD800-\uDBFF]$/, "") || "audio." + ext;
    const options = { httpMetadata: { contentType: mime }, customMetadata: { originalName } };
    const source = boundedAudio(reader, first, size);
    // In Workers both R2.put and signed HTTP PUT require a known length.
    // The non-Workers branch keeps the local Fetch implementation streaming.
    const fixed = typeof FixedLengthStream === "function" ? new FixedLengthStream(size) : null;
    const aborter = new AbortController();
    const transfer = fixed ? source.pipeTo(fixed.writable, { signal: aborter.signal }) : Promise.resolve();
    try {
      const [stored] = await Promise.all([
        adapter.bucket.put(rawKey, fixed?.readable ?? source, options),
        transfer,
      ]);
      if (!stored) throw new StorageError("文件未能写入存储桶，请重试");
      await indexOriginals(env,[{key,originalName,uploaded:stored.uploaded.toISOString()}]);
      return { success: true, key, type: mime, url: "/api/blob/" + key, size, originalName, uploaded: stored.uploaded.toISOString() };
    } finally {
      aborter.abort();
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

import { indexOriginals } from "./media-names";

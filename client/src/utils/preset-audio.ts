import type { PresetFile } from "./media-library";

type AudioFile = Pick<PresetFile, "url" | "size" | "fingerprint">;
type AssetStore = { fetch(request: Request): Promise<Response> };
type AudioRequest = { method: string; url: string; headers: Pick<Headers, "get"> };
type Span = { start: number; end: number };

// A normal ReadableStream response in workerd loses Content-Length, even
// with a header. The fixed-length wrapper preserves it for media decoders.
declare const FixedLengthStream: new (size: number) => {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
};

// Ignore malformed and multipart ranges. A valid range outside the file
// gets 416. Only one contiguous segment is needed by the native player.
export function audioRange(header: string | null, size: number): Span | null | "unsatisfied" {
  if (!header || header.length > 80) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || !(match[1] || match[2])) return null;
  if (!match[1]) {
    const length = Number(match[2]);
    if (!length) return "unsatisfied";
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : size - 1;
  if (start >= size || end < start) return "unsatisfied";
  return { start, end: Math.min(end, size - 1) };
}

// Pages can return the complete file for a Range request. Drop the prefix
// in small chunks and cancel the read at the end of the requested segment.
function sliceAudio(input: ReadableStream<Uint8Array>, skip: number, length: number) {
  const reader = input.getReader();
  let remaining = length;
  const output = new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (remaining > 0) {
        const { value, done } = await reader.read();
        if (done) throw new Error("Incomplete preset audio");
        if (skip >= value.length) {
          skip -= value.length;
          continue;
        }
        const part = value.subarray(skip, skip + remaining);
        skip = 0;
        remaining -= part.length;
        controller.enqueue(part);
        if (!remaining) {
          controller.close();
          await reader.cancel().catch(() => {});
        }
        return;
      }
    },
    cancel: reason => reader.cancel(reason),
  });
  return output;
}

function fixedLength(output: ReadableStream<Uint8Array>, length: number) {
  if (typeof FixedLengthStream === "undefined") return output;
  const stream = new FixedLengthStream(length);
  // pipeTo propagates cancellation to the asset and errors to the response.
  void output.pipeTo(stream.writable).catch(() => {});
  return stream.readable;
}

// Only build-time public presets reach this handler. Never pass a visitor's
// URL, query parameters or credentials on to the asset binding.
export async function servePresetAudio(request: AudioRequest, assets: AssetStore, file: AudioFile) {
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  const etag = '"' + file.fingerprint + '"';
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=3600, no-transform",
    "Content-Type": file.url.endsWith(".mp3") ? "audio/mpeg" : "audio/wav",
    "X-Content-Type-Options": "nosniff",
    "ETag": etag,
  });
  const validator = request.headers.get("If-None-Match");
  if (validator === "*" || validator?.split(",").some(item => item.trim().replace(/^W\//, "") === etag))
    return new Response(null, { status: 304, headers });
  const ifRange = request.headers.get("If-Range");
  const range = request.method === "GET" && (!ifRange || ifRange === etag)
    ? audioRange(request.headers.get("Range"), file.size) : null;
  if (range === "unsatisfied") {
    headers.set("Content-Range", "bytes */" + file.size);
    headers.set("Cache-Control", "no-store");
    return new Response(null, { status: 416, headers });
  }
  const { start, end } = range || { start: 0, end: file.size - 1 };
  const length = end - start + 1;
  const segment = `bytes ${start}-${end}/${file.size}`;
  headers.set("Content-Length", String(length));
  if (range) headers.set("Content-Range", segment);
  if (request.method === "HEAD") return new Response(null, { headers });

  const upstream = new Headers({ "Accept-Encoding": "identity" });
  if (range) upstream.set("Range", `bytes=${start}-${end}`);
  const url = new URL(file.url, request.url);
  const source = await assets.fetch(new Request(url, { headers: upstream }));
  const partial = source.status === 206 && source.headers.get("Content-Range") === segment;
  const size = source.headers.get("Content-Length");
  if (!source.body || (!partial && source.status !== 200) ||
      (size !== null && Number(size) !== (partial ? length : file.size)) ||
      source.headers.get("Content-Type")?.startsWith("text/")) {
    await source.body?.cancel().catch(() => {});
    return new Response(null, { status: source.status === 404 ? 404 : 502, headers: { "Cache-Control": "no-store" } });
  }
  // The initial bytes=0- and already partial responses can stay in the
  // runtime's native pipe without copying the entire track through JS.
  const body = partial || length === file.size ? source.body : sliceAudio(source.body, start, length);
  return new Response(fixedLength(body, length), {
    status: range ? 206 : 200, headers,
  });
}

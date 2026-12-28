import { musicSource } from "../../../../shared/music";

export type TrackFields = { source: string; cover?: string; duration?: number };
type Upload = (accept: (url: string) => void) => Promise<void>;

// Some WebKit installations advertise WAV support but reject local blob URLs.
// Uncompressed WAV and FLAC carry exact timing in their headers. Never read
// the whole clip, assume a 44-byte header, or estimate compressed WAV by size.
async function headerDuration(file: File) {
  if (!/\.(wav|flac)$/i.test(file.name) && !/^audio\/(?:x-)?(?:wav|flac)$/i.test(file.type)) return null;
  const view = new DataView(await file.slice(0, 65536).arrayBuffer());
  if (view.byteLength < 12) return null;
  const u32 = (at: number) => view.getUint32(at, true);
  const u16 = (at: number) => view.getUint16(at, true);
  const tag = (at: number) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4));
  if (tag(0) === "fLaC") { // The first block must be STREAMINFO.
    if (view.byteLength <= 42 || (view.getUint32(4) & 0x7fffffff) !== 34) return null;
    const rate = view.getUint32(18) >>> 12;
    const samples = (view.getUint8(21) & 15) * 2 ** 32 + view.getUint32(22);
    return rate && samples ? Math.max(1, Math.round(samples / rate)) : null;
  }
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  const end = u32(4) + 8;
  if (end > file.size) return null;
  let bytesPerSecond = 0;
  for (let offset = 12; offset + 8 <= Math.min(end, view.byteLength);) {
    const size = u32(offset + 4);
    const data = offset + 8;
    if (data + size > end) return null;
    if (tag(offset) === "fmt ") {
      if (size < 16 || data + 16 > view.byteLength || ![1, 3].includes(u16(data))) return null;
      const frame = u16(data + 12);
      bytesPerSecond = u32(data + 8);
      if (!frame || bytesPerSecond !== u32(data + 4) * frame ||
          frame !== u16(data + 2) * Math.ceil(u16(data + 14) / 8)) return null;
    } else if (tag(offset) === "data" && size && bytesPerSecond) {
      return Math.max(1, Math.round(size / bytesPerSecond));
    }
    offset = data + size + (size & 1);
  }
  return null;
}

/** Read metadata only. A superseded load must release its object URL even if
 * the browser never dispatches an error or loadedmetadata event. */
export async function audioDuration(input: File | string, signal: AbortSignal): Promise<number | null> {
  if (signal.aborted) return null;
  if (typeof input !== "string") {
    const duration = await headerDuration(input).catch(() => null);
    if (signal.aborted) return null;
    if (duration !== null) return duration;
  }
  return new Promise(resolve => {
    if (signal.aborted) return resolve(null);
    const audio = new Audio();
    let objectURL: string | undefined;
    const cancel = () => finish(null);
    const timeout = setTimeout(cancel, 12000);
    function finish(value: number | null) {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      audio.onloadedmetadata = audio.onerror = audio.onabort = null;
      audio.removeAttribute("src");
      audio.load();
      if (objectURL) URL.revokeObjectURL(objectURL);
      resolve(value);
    }
    signal.addEventListener("abort", cancel, { once: true });
    audio.preload = "metadata";
    audio.onabort = audio.onerror = cancel;
    audio.onloadedmetadata = () => {
      const seconds = audio.duration;
      finish(Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.round(seconds)) : null);
    };
    try {
      if (typeof input === "string") audio.src = input;
      else {
        objectURL = URL.createObjectURL(input);
        audio.src = objectURL;
      }
    } catch { cancel(); }
  });
}

/** Audio, cover and duration can finish independently. A later edit only
 * invalidates requests for that row and field. */
export function createTrackEditor(
  report: (seconds: number | null) => void,
  inspect = audioDuration,
) {
  const probes = new Map<TrackFields, AbortController>();
  type Ticket = { keepDuration: boolean };
  const uploads = { source: new Map<TrackFields, Ticket>(), cover: new Map<TrackFields, Ticket>() };

  function cancelProbe(track: TrackFields) {
    const controller = probes.get(track);
    probes.delete(track);
    controller?.abort();
  }

  function edit(track: TrackFields, field: "source" | "cover" | "duration") {
    if (field === "duration") {
      const inFlight = uploads.source.get(track);
      if (inFlight) inFlight.keepDuration = true;
    } else uploads[field].delete(track);
    if (field !== "cover") cancelProbe(track);
  }

  async function probe(track: TrackFields, file?: File) {
    cancelProbe(track);
    const { source, duration } = track;
    const input = file ?? musicSource(source);
    if (!input) return report(null);
    const controller = new AbortController();
    probes.set(track, controller);
    const seconds = await inspect(input, controller.signal).catch(() => null);
    if (probes.get(track) !== controller) return;
    probes.delete(track);
    if (track.source !== source || track.duration !== duration) return;
    if (seconds !== null) track.duration = seconds;
    if (!file || seconds === null) report(seconds);
  }

  async function upload(track: TrackFields, field: "source" | "cover", file: File, send: Upload) {
    edit(track, field);
    const pending = uploads[field];
    const ticket: Ticket = { keepDuration: false };
    pending.set(track, ticket);
    const before = track[field];
    const duration = track.duration;
    try {
      await send(url => {
        if (pending.get(track) !== ticket || track[field] !== before) return;
        track[field] = url;
        if (field === "source") {
          cancelProbe(track);
          if (ticket.keepDuration || track.duration !== duration) return;
          track.duration = undefined;
          void probe(track, file);
        }
      });
    } finally {
      if (pending.get(track) === ticket) pending.delete(track);
    }
  }

  function reset() {
    uploads.source.clear();
    uploads.cover.clear();
    for (const track of probes.keys()) cancelProbe(track);
  }

  return { probe, upload, edit, reset };
}

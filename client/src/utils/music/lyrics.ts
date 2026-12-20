import type { TrackDescriptor } from "../../types/musicConfig";

export type LyricLine = { at: number | null; text: string };
const stamp = /\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g;

export function parseLyrics(raw: unknown): LyricLine[] {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 65536) return [];
  const timed: LyricLine[] = [], plain: LyricLine[] = [];
  const offset = Number(/\[offset:\s*([+-]?\d{1,7})\s*\]/i.exec(raw)?.[1] || 0) / 1000;
  for (const row of raw.split(/\r?\n/, 1200)) {
    const text = row.replace(stamp, "").trim();
    if (!text || /^\[(?:ar|ti|al|by|offset|length|re|ve):.*\]$/i.test(text)) continue;
    const value = text.slice(0, 512);
    plain.push({ text: value, at: null });
    for (const [, minute, second, fraction] of row.matchAll(stamp)) {
      const at = +minute * 60 + +second + Number("0." + (fraction || "0")) - offset;
      timed.push({ text: value, at: Math.max(0, Math.round(at * 1000) / 1000) });
      if (timed.length >= 1600) break;
    }
    if (timed.length >= 1600) break;
  }
  return timed.length ? timed.sort((a,b) => a.at! - b.at!) : plain;
}

export function activeLyric(lines: LyricLine[], position: number) {
  let lo = 0, hi = lines.length;
  if (lines[0]?.at == null) return -1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].at! <= position) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export async function loadLyrics(track: TrackDescriptor, signal: AbortSignal) {
  if (track.inlineLyrics) return parseLyrics(track.inlineLyrics);
  const params = track.lyricsId || (track.hasLyrics ? "track=" + encodeURIComponent(track.id) : "");
  if (!params) return [];
  const response = await fetch("/api/music/lyrics?" + params, { signal });
  if (!response.ok) return [];
  return parseLyrics((await response.json()).lyrics);
}

export const musicReturnModes = ["resume","restart","first"] as const;
export type MusicReturnMode = typeof musicReturnModes[number];
export function validMusicReturnMode(value: unknown): value is MusicReturnMode {
  return musicReturnModes.some(mode => mode === value);
}

/** Older libraries may have no id or use numeric ids. Keep both players in sync
 * without ever including a temporary signed URL in the identifier. */
export function trackId(value: unknown, index: number): string {
  const id = typeof value === "number" || typeof value === "string" ? String(value).trim() : "";
  return id || `legacy-track-${index + 1}`;
}

export function musicSource(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const src = value.trim();
  if (!src || /[\x00-\x1f\\]/.test(src)) return null;
  if (/^(?:https?:)?\/\//i.test(src)) {
    try {
      const parsed = new URL(src, "https://media.invalid/");
      return !parsed.username && !parsed.password ? src : null;
    } catch {
      return null;
    }
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(src) || /^[#?]/.test(src)) return null;
  return src.startsWith("/") ? src : "/" + src.replace(/^\.\//, "");
}

export function musicTrackError(tracks: unknown): string | null {
  if (!Array.isArray(tracks)) return "曲目列表格式不正确";
  const ids = new Set<string>();
  let lyricsLength = 0;
  for (const [index, track] of tracks.entries()) {
    const name = `第 ${index + 1} 首曲目`;
    if (!track || typeof track.title !== "string" || !track.title.trim()) return name + "缺少标题";
    if (!musicSource(track.source)) return name + "的音频地址无效";
    if (track.cover && !musicSource(track.cover)) return name + "的封面地址无效";
    if (track.lyrics != null) {
      if (typeof track.lyrics !== "string" || track.lyrics.length > 10000) return name + "的歌词不能超过 10000 字符";
      lyricsLength += track.lyrics.length;
      if (lyricsLength > 50000) return "整份歌单的歌词不能超过 50000 字符";
    }
    const id = trackId(track.id, index);
    if (ids.has(id)) return name + "的编号重复";
    ids.add(id);
  }
  return null;
}

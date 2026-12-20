/** Shared by the visual editor, Markdown preview and public renderer. */
export interface AudioClip {
  title: string;
  src: string;
}

export function audioLabel(name: string) {
  const clean = name.replace(/\.(?:mp3|flac|m4a|ogg|wav|aac|opus|webm)$/i, "")
    .replace(/[\x00-\x1f[\]{}<>"$\\]/g, " ").replace(/\s+/g, " ").trim();
  return Array.from(clean || "Audio").slice(0, 140).join("");
}

export function audioSource(value: string) {
  if (!value || value.length > 2048 || /[\s\\<>"'\x00-\x1f]/.test(value) ||
      !/^(?:\/(?!\/)|https:\/\/[^/])/i.test(value)) return "";
  try {
    const url = new URL(value, "https://shirine.invalid/");
    if (url.username || url.password || url.protocol !== "https:") return "";
    if (value.startsWith("/") && !/^\/(?:api\/(?:upload\/)?blob|assets)\//.test(url.pathname)) return "";
    return value;
  } catch { return ""; }
}

export function audioMarkdown(clip: AudioClip) {
  const src = audioSource(clip.src);
  return src ? ':audio-reader[' + audioLabel(clip.title) + ']{src="' + src + '"}' : "";
}

export function parseAudioLine(line: string): AudioClip | null {
  const match = /^:audio-reader\[([^\]\n\r]{1,280})\]\{src="([^"\r\n]{1,2048})"\}[ \t]*$/.exec(line);
  if (!match || !match[1].trim() || !audioSource(match[2])) return null;
  return { title: match[1].trim(), src: match[2] };
}

// Only a freestanding directive creates a player. Examples inside fenced or
// indented code and inline snippets must never fetch the media.
export function registerAudio(md: any) {
  md.block.ruler.before("paragraph", "audio_clip", (state: any, start: number, _end: number, silent: boolean) => {
    if (state.sCount[start] - state.blkIndent >= 4) return false;
    const line = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start]);
    const clip = parseAudioLine(line);
    if (!clip) return false;
    if (silent) return true;
    const token = state.push("audio_clip", "", 0);
    token.map = [start, start + 1];
    token.content = clip.title;
    token.attrSet("src", clip.src);
    state.line = start + 1;
    return true;
  }, { alt: ["paragraph"] });
  md.renderer.rules.audio_clip = (tokens: any[], index: number) => {
    const clip = tokens[index];
    const title = md.utils.escapeHtml(clip.content);
    const src = md.utils.escapeHtml(clip.attrGet("src"));
    return '<figure class="shirine-audio"><figcaption>' + title + '</figcaption>' +
      '<audio controls preload="none" src="' + src + '" aria-label="' + title + '"></audio></figure>\n';
  };
}

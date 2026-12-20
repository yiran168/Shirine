// A preview can end inside a directive or a signed media URL. Keep the track
// name in excerpts, including when SQL truncated the source attribute.
export function audioCaptions(source: string): string {
  return source.replace(/^[ \t]*:audio-reader\[([^\]\r\n]{1,280})(?:\](?:\{[^\r\n]*)?)?$/gm, "♫ $1");
}

export function publicExcerpt(source: string): string {
  return audioCaptions(source)
    .replace(/!\[[^\]]*(?:\]\([^)]*(?:\)|$)|$)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*(?:\)|$)/g, "$1")
    .replace(/<[^>]*(?:>|$)|(?:https?:\/\/|\/api\/(?:upload\/)?blob\/)\S+/gi, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/\s+/g, " ").trim();
}

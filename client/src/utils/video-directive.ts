import { type Video, videoFromInput } from "../../../shared/moment-video";
export { type Video, videoFromInput };

export function videoDirective(video: Video) {
  if (video.provider === "youtube") return `::youtube[${video.id}]`;
  if (video.page > 1) return `::bilibili{bvid="${video.id}" p=${video.page}}`;
  return `::bilibili[${video.id}]`;
}

export function parseVideoBlock(line: string): Video | null {
  if (!line.startsWith("::") || line.length > 4096) return null;
  const parts = /^::(bilibili|youtube)(?:\{([^{}]+)\}|\[([\w-]+)\])\s*$/.exec(line);
  if (!parts) return null;
  const [, provider, attributes = "", direct] = parts;
  const attrs = new Map<string, string>();
  for (const pair of attributes.matchAll(/(?:^|\s+)(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))/g)) {
    attrs.set(pair[1], pair[2] ?? pair[3] ?? pair[4]);
  }
  const id = direct || attrs.get(provider === "bilibili" ? "bvid" : "id") || "";
  const page = attrs.get("p") ?? attrs.get("page");
  if (!/^[\w-]+$/.test(id) || (provider === "bilibili" && page && !/^[1-9]\d{0,4}$/.test(page))) return null;
  const parsed = videoFromInput(id);
  if (!parsed || parsed.provider !== provider) return null;
  return provider === "bilibili" ? { ...parsed, page: Number(page || "1") } : parsed;
}

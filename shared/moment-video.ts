// Normalize links to provider IDs, never to arbitrary iframe URLs.
export type Video = { provider: "bilibili" | "youtube"; id: string; page: number };

function bilibili(id: string, p?: string | null): Video | null {
  if (!/^BV[A-Za-z0-9]{10}$/.test(id) || (p && !/^[1-9]\d{0,4}$/.test(p))) return null;
  return { provider: "bilibili", id, page: Number(p || "1") };
}

function youtube(id: string): Video | null {
  return /^[a-zA-Z0-9_-]{11}$/.test(id) ? { provider: "youtube", id, page: 1 } : null;
}

export function videoFromInput(input: string): Video | null {
  const raw = input.trim();
  if (!raw || raw.length > 2048) return null;
  if (!/^https?:\/\//i.test(raw)) return bilibili(raw) ?? youtube(raw);
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
    if (host === "bilibili.com") {
      return bilibili(/^\/video\/([^/]+)\/?$/.exec(url.pathname)?.[1] || "", url.searchParams.get("p"));
    }
    if (host === "youtu.be") return youtube(/^\/([^/]+)\/?$/.exec(url.pathname)?.[1] || "");
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      return youtube(url.pathname === "/watch" ? url.searchParams.get("v") || ""
        : /^\/(?:embed|live|shorts)\/([^/]+)\/?$/.exec(url.pathname)?.[1] || "");
    }
  } catch { /* Not a URL supported by this editor. */ }
  return null;
}

export type MomentVideo = Video & { title: string; url: string; cover: string };

export function videoLink(video: Video): string {
  if (video.provider === "youtube") return "https://www.youtube.com/watch?v=" + video.id;
  return "https://www.bilibili.com/video/" + video.id + "/" + (video.page > 1 ? "?p=" + video.page : "");
}

export function videoFrame(video: Video) {
  if (video.provider === "youtube") return "https://www.youtube-nocookie.com/embed/" + video.id + "?rel=0&autoplay=1";
  return "https://player.bilibili.com/player.html?bvid=" + video.id + "&page=" + video.page + "&high_quality=1&danmaku=0&autoplay=1";
}

function coverAddress(raw: unknown) {
  if (raw == null || raw === "") return "";
  if (typeof raw !== "string" || raw.length > 2048 || /[\s\\<>"\x00-\x1f]/.test(raw) || !/^(https:\/\/|\/(?!\/))/i.test(raw)) return null;
  try {
    const address = new URL(raw, "https://shirine.invalid/");
    if (address.username || address.password) return null;
    return raw;
  } catch { return null; }
}

// Only the canonical URL, title and cover are accepted. Re-derive provider
// and frame IDs each time, including for documents imported from a backup.
export function momentVideo(value: unknown): MomentVideo | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string,unknown>;
  const video = typeof input.url === "string" && videoFromInput(input.url);
  const title = input.title ?? "";
  const cover = coverAddress(input.cover);
  if (!video || cover == null || typeof title !== "string" || title.length > 120 || /[\x00-\x1f]/.test(title)) return null;
  return { ...video, url: videoLink(video), title: title.trim(), cover };
}

export function storedVideo(raw: string | null) {
  return videoFields(raw).video;
}

export function suggestedVideo(markdown: string) {
  const link = markdown.split(/\r?\n/).find(line => /^https?:\/\//i.test(line.trim()) && videoFromInput(line));
  const parsed = link && videoFromInput(link);
  return parsed ? videoLink(parsed) : "";
}

// Positions count preceding photos so existing photo URLs and descriptions
// remain compatible. Equal positions keep the author's video order.
export type PlacedVideo=MomentVideo & {after:number};
export const maxMomentVideos=6;
export function momentVideos(raw:unknown,imageCount:number):PlacedVideo[]|null {
  if(!Array.isArray(raw) || raw.length>maxMomentVideos)return null;
  const out:PlacedVideo[]=[];
  for(const item of raw) {
    const video=momentVideo(item);
    if(!video || !Number.isSafeInteger(item.after) || item.after<0 || item.after>imageCount ||
       (out.length && item.after<out[out.length-1].after))return null;
    out.push({...video,after:item.after});
  }
  return out;
}
export function storedMomentVideos(raw: string | null, imageCount: number): PlacedVideo[] | null {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (data === null) return [];
    const legacy = momentVideo(data);
    return legacy ? [{ ...legacy, after: 0 }] : momentVideos(data, imageCount);
  } catch { return null; }
}
export function readMomentVideos(raw:string|null) {
  return storedMomentVideos(raw, Number.MAX_SAFE_INTEGER) ?? [];
}
export function videoFields(raw:string|null) {
  const videos=readMomentVideos(raw);
  return {video:videos.length?momentVideo(videos[0]):null,videos};
}
export function momentGroups<T>(photos:T[],videos:PlacedVideo[]) {
  const groups:({images:T[];video?:never}|{video:PlacedVideo;images?:never})[]=[];
  let at=0;
  for(const video of videos) {
    const next=Math.min(photos.length,video.after);
    if(next>at)groups.push({images:photos.slice(at,next)});
    groups.push({video});
    at=next;
  }
  if(at<photos.length)groups.push({images:photos.slice(at)});
  return groups;
}

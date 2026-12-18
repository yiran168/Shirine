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
  return provider === "bilibili"
    ? bilibili(direct || attrs.get("bvid") || "", attrs.get("p") ?? attrs.get("page"))
    : youtube(direct || attrs.get("id") || "");
}

import type { Env } from "../types";
import { normalizeLegacyAvatar } from "./avatar-presets";

const MAX_AGE = 600;
async function mac(value: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signed), x => x.toString(16).padStart(2, "0")).join("");
}
export function encodeMediaKey(key: string) {
  return key.split("/").map(segment => encodeURIComponent(segment)
    .replace(/[!'()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase())).join("/");
}

export async function signedMediaUrl(key: string, env: Env) {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  const signature = await mac(`${key}:${expires}`, env.JWT_SECRET);
  return `/api/blob/${encodeMediaKey(key)}?expires=${expires}&signature=${signature}`;
}
export async function verifyMediaSignature(key: string, url: URL, env: Env, allowExpired = false) {
  const expires = Number(url.searchParams.get("expires"));
  const signature = url.searchParams.get("signature") || "";
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(expires) || expires < now - (allowExpired ? 86400 : 0) || expires > now + MAX_AGE || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected = await mac(`${key}:${expires}`, env.JWT_SECRET);
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return difference === 0;
}

// Consume the whole link so that an external URL containing /api/blob/ in its
// path or query cannot be mistaken for a second, site-local URL.
export const MEDIA_LINKS = /(?:(?:https?:)?\/\/|\/api\/(?:upload\/)?blob\/)[^\s"'<>()[\]\\]+/gi;
const PROXY_PREFIX = /^\/api\/(?:upload\/)?blob\//;

export function mediaProxyOrigins(env: Env, requestUrl: string) {
  return [new URL(requestUrl).origin, ...(env.ALLOWED_ORIGINS || "").split(",").map(origin => origin.trim()).filter(Boolean)];
}

function proxyPath(source: string, origins: readonly string[]) {
  if (PROXY_PREFIX.test(source)) return source;
  if (!source.includes("/api/") || !/^https?:\/\//i.test(source)) return;
  try {
    const url = new URL(source);
    if (url.username || url.password || !origins.includes(url.origin) || !PROXY_PREFIX.test(url.pathname)) return;
    return url.pathname + url.search + url.hash;
  } catch { return; }
}

/** Publication checks and signing must agree on which object a URL denotes. */
export function mediaKeyFromUrl(source: string, bases: readonly string[], origins: readonly string[]) {
  const base = bases.find(base => source.startsWith(base + "/"));
  const path = base ? source.slice(base.length + 1) : proxyPath(source, origins)?.replace(PROXY_PREFIX, "");
  const key = path?.split(/[?#]/, 1)[0];
  if (!key) return;
  try { return decodeURIComponent(key); } catch { return; }
}

/** Replace storage origins in API data, including Markdown image/audio URLs. */
export async function protectMediaUrls(value: unknown, bases: string[], env: Env, admin = false, origins: readonly string[] = []): Promise<unknown> {
  const knownBases = bases.filter(Boolean).map(base => base.replace(/\/+$/, ""));
  const signed = new Map<string, Promise<string>>();
  async function visit(item: any, field = ""): Promise<any> {
    if (["publicR2Url", "effectivePublicR2Url", "fallbackR2Url"].includes(field)) return admin ? item : "";
    if (Array.isArray(item)) return Promise.all(item.map(x => visit(x)));
    if (item && typeof item === "object") return Object.fromEntries(await Promise.all(Object.entries(item).map(async ([key, val]) => [key, await visit(val, key)])));
    if (typeof item !== "string") return item;
    if (field === "avatar") item = normalizeLegacyAvatar(item);
    if (/(?:password|secret|token|credential|api.?key)$/i.test(field)) return item;
    const matches = [...item.matchAll(MEDIA_LINKS)];
    if (!matches.length) return item;
    // Replace original spans exactly once. Re-scanning signed text double-signs
    // repeated links and can corrupt longer keys with the same prefix.
    const parts: (string | Promise<string>)[] = [];
    let end = 0;
    for (const match of matches) {
      const url = match[0];
      const key = mediaKeyFromUrl(url, knownBases, origins);
      if (!key) continue;
      if (!signed.has(key)) signed.set(key, signedMediaUrl(key, env));
      parts.push(item.slice(end, match.index), signed.get(key)!);
      end = match.index! + url.length;
    }
    if (!parts.length) return item;
    parts.push(item.slice(end));
    return (await Promise.all(parts)).join("");
  }
  return visit(value);
}

const MEDIA_FIELDS = new Set([
  "avatar", "image", "images", "photos", "cover", "coverUrl", "coverImage", "thumbnail", "poster",
  "url", "src", "source", "audio", "audioUrl", "background", "banner", "bannerDesktop", "bannerMobile",
  "favicon", "logo", "content", "description",
]);

/** Only media/content fields contain presentation signatures; account data is opaque. */
export function canonicalizeMediaInput(value: any, origins: readonly string[] = [], field = ""): any {
  if (Array.isArray(value)) return value.map(item => canonicalizeMediaInput(item, origins, field));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, val]) => [
    key, canonicalizeMediaInput(val, origins, field === "src" && ["desktop", "mobile", "light", "dark"].includes(key) ? "src" : key),
  ]));
  if (typeof value !== "string" || !MEDIA_FIELDS.has(field)) return value;
  const media = field === "avatar" ? normalizeLegacyAvatar(value) : value;
  if (!media.includes("/api/")) return media;
  return media.replace(MEDIA_LINKS, (source: string) => {
    const path = proxyPath(source, origins);
    if (!path) return source;
    return path.replace(PROXY_PREFIX, "/api/blob/").replace(/\?expires=\d+(?:&|&amp;)signature=[a-f0-9]{64}/, "");
  });
}

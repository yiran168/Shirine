import type { Env } from "../types";
import { readBoundedJson } from "./response-json";

type Link = { id: number; url: string; avatar: string; updated_at: number; previous: string | null };
const optIn = "friend_checks_v1";
export function friendUrl(raw: string) {
  try {
    const u = new URL(raw);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      u.search ||
      raw.length > 2048 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(u.hostname) ||
      /\.(?:local|localhost|onion|home|internal|test|invalid|example|lan|arpa)$/.test(u.hostname)
    )
      return;
    u.hash = "";
    return u;
  } catch {
    return;
  }
}
function routable(value: string) {
  if (value.includes(":"))
    return /^[23][\da-f]{3}:/i.test(value) && !/^2001:(?:0*:|db8:|0?1[0-9a-f]:)/i.test(value);
  const n = value.split(".").map(Number);
  if (n.length !== 4 || n.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) return false;
  const [a, b] = n;
  return (
    a > 0 &&
    a < 224 &&
    a !== 10 &&
    a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && (b === 168 || b === 0)) &&
    !(a === 198 && (b === 18 || b === 19 || b === 51)) &&
    !(a === 203 && b === 0)
  );
}
async function publicAnswers(name: string, signal: AbortSignal) {
  const replies = await Promise.all(
    ["A", "AAAA"].map(async (type) => {
      const result = await fetch(
        "https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(name) + "&type=" + type,
        {
          signal,
          redirect: "error",
          headers: { Accept: "application/dns-json" },
        },
      );
      if (!result.ok) throw Error();
      const answer = await readBoundedJson(result, 32768);
      if (answer.Status !== 0) throw Error();
      return (answer.Answer || [])
        .filter((entry: { type: number }) => entry.type === 1 || entry.type === 28)
        .map((entry: { data: string }) => entry.data) as string[];
    }),
  );
  const records = replies.flat();
  return records.length > 0 && records.every(routable);
}
async function headerText(r: Response) {
  const reader = r.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let body = "",
    left = 65536;
  try {
    while (left > 0) {
      const { done, value } = await reader.read();
      if (done) break;
      body += decoder.decode(value.subarray(0, left), { stream: true });
      left -= value.length;
      if (/<\/title\s*>/i.test(body)) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const title = /<title(?:\s[^>]{0,500})?>([^<]{1,512})<\/title\s*>/i.exec(body)?.[1];
  return (title || "")
    .replace(/&amp;/gi, "&")
    .replace(/[\s\x00-\x1f]+/g, " ")
    .trim()
    .slice(0, 120);
}
async function inspectUrl(raw: string, picture: boolean) {
  const u = friendUrl(raw);
  if (!u) return { status: "manual", title: "" };
  const signal = AbortSignal.timeout(6500);
  try {
    if (!(await publicAnswers(u.hostname, signal))) return { status: "manual", title: "" };
    const options = {
      signal,
      method: "GET",
      redirect: "manual",
      credentials: "omit",
      headers: {
        Accept: picture ? "image/*" : "text/html",
        Range: picture ? "bytes=0-2047" : "bytes=0-65535",
      },
    } as const;
    const r = await fetch(u.href, options);
    const type = r.headers.get("content-type") || "";
    const status = String(r.status);
    if (!picture && r.ok && /^text\/html/i.test(type)) return { status, title: await headerText(r) };
    await r.body?.cancel();
    return { status: picture && r.ok && !/^image\//i.test(type) ? "invalid" : status, title: "" };
  } catch {
    return { status: "unreachable", title: "" };
  }
}

// Accept database IDs only. Never use a URL supplied by the check request.
// No redirect is followed, and only a short title and status are retained.
export async function checkFriend(env: Env, id?: number) {
  const db = env.DB;
  const link = await db
    .prepare(
      `SELECT f.id,f.url,f.avatar,f.updated_at,x.title previous FROM friends f
    LEFT JOIN friend_checks x ON x.friend_id=f.id AND x.version=f.updated_at
    WHERE f.accepted=1 AND ((?=0 AND (x.checked IS NULL OR x.checked<unixepoch()-86400)
      AND EXISTS(SELECT 1 FROM system_configs WHERE key=? AND value='1')) OR f.id=?)
    ORDER BY coalesce(x.checked,0),f.id LIMIT 1`,
    )
    .bind(id || 0, optIn, id || 0)
    .first<Link>();
  if (!link) return;
  const [page, picture] = await Promise.all([inspectUrl(link.url, false), inspectUrl(link.avatar, true)]);
  const title = link.previous || page.title;
  const changed = Number(!!page.title && !!title && page.title !== title);
  const saved = await db
    .prepare(
      `INSERT OR REPLACE INTO friend_checks(friend_id,version,page,picture,title,changed)
    SELECT id,updated_at,?,?,?,? FROM friends WHERE id=? AND updated_at=? AND url=? AND avatar=? AND accepted=1`,
    )
    .bind(
      page.status,
      picture.status,
      page.title || title,
      changed,
      link.id,
      link.updated_at,
      link.url,
      link.avatar,
    )
    .run();
  if (saved.meta.changes)
    return {
      page: page.status,
      picture: picture.status,
      title: page.title || title,
      changed,
      checked: Math.floor(Date.now() / 1000),
    };
}

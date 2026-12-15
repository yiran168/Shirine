import { or, sql, type SQLWrapper } from "drizzle-orm";
import type { Env } from "../types";
import { encodeMediaKey } from "./media-access";
import { mediaOrigins } from "./r2-config";

// A substring (or a SQL LIKE wildcard) is not evidence that an object was
// published. Match complete media paths after extracting URLs from Markdown/JSON.
export function objectCandidates(column: SQLWrapper, key: string) {
  const variants = new Set([key, key.split("/").map(encodeURIComponent).join("/"), encodeMediaKey(key)]);
  // D1 limits LIKE patterns to 50 bytes. Typical generated keys are already longer.
  // Include mixed-case percent escapes; matchesObject verifies the exact decoded key.
  return or(...Array.from(variants, value => value.includes("%")
    ? sql`instr(lower(${column}), lower(${value})) > 0`
    : sql`instr(${column}, ${value}) > 0`));
}

function matchesObject(value: string | null | undefined, key: string, storageBases: string[], proxyOrigins: string[]): boolean {
  if (!value) return false;
  const urls = value.match(/(?:https?:\/\/[^\s"'<>()[\]\\]+|\/api\/(?:upload\/)?blob\/[^\s"'<>()[\]\\]+)/g) || [];
  return urls.some(source => {
    try {
      const base = storageBases.find(base => source.startsWith(base + "/"));
      if (base) return decodeURIComponent(source.slice(base.length + 1).split(/[?#]/)[0]) === key;
      const url = new URL(source, proxyOrigins[0]);
      if (!source.startsWith("/api/") && !proxyOrigins.includes(url.origin)) return false;
      if (!/^\/api\/(?:upload\/)?blob\//.test(url.pathname)) return false;
      return decodeURIComponent(url.pathname.replace(/^\/api\/(?:upload\/)?blob\//, "")) === key;
    } catch { return false; }
  });
}

export async function mediaMatcher(env: Env, requestUrl: string) {
  const bases = await mediaOrigins(env);
  const origins = [new URL(requestUrl).origin, ...(env.ALLOWED_ORIGINS || "").split(",").map(origin => origin.trim()).filter(Boolean)];
  return (value: string | null | undefined, key: string) => matchesObject(value, key, bases, origins);
}

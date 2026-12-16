import { or, sql, type SQLWrapper } from "drizzle-orm";
import type { Env } from "../types";
import { encodeMediaKey, MEDIA_LINKS, mediaKeyFromUrl, mediaProxyOrigins } from "./media-access";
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
  return value.match(MEDIA_LINKS)?.some(source => mediaKeyFromUrl(source, storageBases, proxyOrigins) === key) ?? false;
}

export async function mediaMatcher(env: Env, requestUrl: string) {
  const bases = await mediaOrigins(env);
  const origins = mediaProxyOrigins(env, requestUrl);
  return (value: string | null | undefined, key: string) => matchesObject(value, key, bases, origins);
}

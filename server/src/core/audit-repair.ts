import type { Env } from "../types";
import { storedPublication } from "./publication-document";
import { MEDIA_LINKS, mediaKeyFromUrl, mediaProxyOrigins } from "./media-access";
import { mediaOrigins } from "./r2-config";
import { targetLabel } from "../../../shared/publication-check";
import { validImageKey } from "./media-replacement";
import type { Kind } from "./content-lifecycle";

// The saved report contains only short labels. Resolve a current, unique
// storage key on demand before starting the existing per-reference review.
export async function resolveRepair(env: Env, url: string, kind: Kind, id: number, label: unknown) {
  if (typeof label !== "string" || !label || label.length > 96) return;
  const db = env.DB;
  const report = await db
    .prepare("SELECT issues FROM desk_scans WHERE kind=? AND target_id=?")
    .bind(kind, id)
    .first<string>("issues");
  if (
    !report ||
    !JSON.parse(report).some(
      (i: { target?: string; code: string }) =>
        i.target === label && ["mixed", "notFound", "exposed", "unavailable"].includes(i.code),
    )
  )
    return;
  const bases = await mediaOrigins(env),
    origins = mediaProxyOrigins(env, url);
  const found = new Set<string>();
  function check(raw?: string) {
    for (const address of raw?.match(MEDIA_LINKS) || []) {
      const key = mediaKeyFromUrl(address, bases, origins);
      if (validImageKey(key) && targetLabel(key) === label) found.add(key);
    }
  }
  if (kind === "album") {
    const info = await db
      .prepare("SELECT cover,description FROM albums WHERE id=?")
      .bind(id)
      .first<{ cover: string; description: string }>();
    check(info?.cover);
    check(info?.description);
    let start = 0;
    for (let i = 0; i < 24; i++) {
      const { results } = await db
        .prepare("SELECT id,url FROM album_photos WHERE album_id=? AND id>? ORDER BY id LIMIT 128")
        .bind(id, start)
        .all<{ id: number; url: string }>();
      for (const p of results) check(p.url);
      if (results.length < 128) break;
      if (i === 23 || found.size > 1) return;
      start = results.at(-1)!.id;
    }
  } else if (kind === "page") {
    check((await db.prepare("SELECT content FROM pages WHERE id=?").bind(id).first<string>("content")) || "");
  } else {
    const doc = (await storedPublication(db, kind, id))?.doc;
    if (!doc) return;
    check(doc.content);
    if ("cover" in doc) check(doc.cover);
    if ("description" in doc) check(doc.description);
    if ("media" in doc) doc.media?.forEach(check);
  }
  return found.size === 1 ? [...found][0] : undefined;
}

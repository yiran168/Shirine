import { checkPostPaths } from "./post-paths";
import type { Env } from "../types";
import { isAccessMode } from "../../../shared/content-access";
import { fitsContentRow } from "../../../shared/content-size";
import { memberContent, malformedLogin, outsideExamples } from "../../../shared/member-content";
import { readMomentVideos } from "../../../shared/moment-video";
import {
  embeddedImages,
  targetLabel,
  type IssueCode,
  type PublicationInput,
  type PublicationReport,
} from "../../../shared/publication-check";
import { MEDIA_LINKS, mediaKeyFromUrl, mediaProxyOrigins } from "./media-access";
import { mediaOrigins } from "./r2-config";
import { reservedPreview } from "./thumbnails";
import { storageAdapter, parseStorageObjectKey } from "./storage";

const maxObjects = 24;
const kinds = ["post", "page", "moment", "album"];

export function validPublication(value: PublicationInput) {
  return (
    value &&
    kinds.includes(value.kind) &&
    Number.isSafeInteger(value.id) &&
    value.id >= 0 &&
    typeof value.content === "string" &&
    [value.title, value.description, value.cover].every(v => v === undefined || typeof v === "string") &&
    (value.media === undefined ||
      (Array.isArray(value.media) &&
        value.media.length <= 5000 &&
        value.media.every(item => typeof item === "string" && item.length <= 4096))) &&
    (value.restricted === undefined || typeof value.restricted === "boolean") &&
    fitsContentRow(value)
  );
}

export async function storedPublication(db: D1Database, kind: "post" | "moment", id: number) {
  const target = kind === "post" ? "posts" : "moments";
  const row = await db
    .prepare(
      `SELECT p.id,p.content,coalesce(v.revision,'') revision,
    ${kind === "post" ? "p.image,p.title,p.description,p.encrypted,p.permission_type mode" : "p.images,p.video"}
    FROM ${target} p LEFT JOIN draft_versions v ON v.kind=? AND v.target_id=p.id WHERE p.id=?
    AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind=? AND target_id=p.id)`,
    )
    .bind(kind, id, kind)
    .first<{
      id: number;
      title: string;
      description: string;
      image: string;
      content: string;
      images: string;
      video: string;
      mode: string;
      encrypted: number;
      revision: string;
    }>();
  if (!row) return;
  const { content, revision } = row;
  if (kind === "post")
    return {
      revision,
      doc: {
        kind,
        id,
        content,
        title: row.title,
        description: row.description,
        cover: row.image,
        restricted: !!row.encrypted || !isAccessMode(row.mode) || row.mode !== "public",
      },
    };
  const media: string[] = [];
  try {
    const images = JSON.parse(row.images);
    if (Array.isArray(images))
      for (const image of images) {
        const source = typeof image === "string" ? image : image?.src || image?.url;
        if (typeof source === "string") media.push(source);
      }
  } catch {
    /* legacy moments with no images */
  }
  for (const { cover } of readMomentVideos(row.video)) if (cover) media.push(cover);
  return { revision, doc: { kind, id, content, media } };
}

type Source = { kind: string; id: number; locked: number; body: string; extra: string };
// Use a bounded, set-based query grouped by object keys. Only inspect rows
// carrying one of those exact media paths. Never return other documents.
async function conflictingObjects(
  db: D1Database,
  doc: PublicationInput,
  keys: Map<string, number>,
  keyOf: (s: string) => string | undefined,
) {
  const terms = [
    ...new Set([...keys.keys()].flatMap(key => [key, key.split("/").map(encodeURIComponent).join("/")])),
  ];
  const filter = terms.map(() => "instr(lower(extra||char(10)||body),lower(?))>0").join(" OR ");
  const conflicts = new Set<string>();
  let complete = false;
  for (let page = 0; page < 6; page++) {
    const { results } = await db
      .prepare(
        `WITH sources(kind,id,locked,body,extra) AS (
      SELECT 'post',id,(draft OR permission_type!='public' OR encrypted OR coalesce(password,'')!=''),content,image FROM posts
      UNION ALL SELECT 'moment',id,draft,content,images||char(10)||video FROM moments
      UNION ALL SELECT 'page',id,draft,content,'' FROM pages
      UNION ALL SELECT 'album',id,(draft OR permission_type!='public' OR encrypted OR coalesce(password,'')!=''),'',cover FROM albums
      UNION ALL SELECT 'album',album_id,(a.draft OR a.permission_type!='public' OR a.encrypted OR coalesce(a.password,'')!=''),'',p.url
        FROM album_photos p JOIN albums a ON a.id=p.album_id
    ) SELECT * FROM sources WHERE NOT(kind=? AND id=?)
      AND NOT EXISTS(SELECT 1 FROM content_trash tr WHERE tr.kind=sources.kind AND tr.target_id=sources.id AND tr.was_public=1)
      AND NOT EXISTS(SELECT 1 FROM recovered_public_drafts rp WHERE rp.kind=sources.kind AND rp.target_id=sources.id)
      AND (${filter})
      ORDER BY kind,id LIMIT 10 OFFSET ?`,
      )
      .bind(doc.kind, doc.id, ...terms, page * 10)
      .all<Source>();
    for (const row of results) {
      const body = row.body || "",
        extra = row.extra || "";
      const visible = new Set((extra + "\n" + memberContent(body, false, false)).match(MEDIA_LINKS)?.map(keyOf));
      for (const source of (extra + "\n" + body).match(MEDIA_LINKS) || []) {
        const key = keyOf(source);
        if (key && keys.has(key) && (row.locked || !visible.has(key) || keys.get(key) !== 1)) conflicts.add(key);
      }
    }
    if (results.length < 10) {
      complete = true;
      break;
    }
  }
  return { conflicts, complete };
}

export async function checkPublication(env: Env, url: string, doc: PublicationInput) {
  const report: PublicationReport = { issues: [], objects: 0, links: 0 };
  const seen = new Set<string>();
  const add = (code: IssueCode, raw = "") => {
    const target = targetLabel(raw);
    if (seen.has(code + "|" + target)) return;
    seen.add(code + "|" + target);
    if (report.issues.length < 80) report.issues.push({ code, target });
    else if (report.issues.length === 80) report.issues.push({ code: "tooMany" });
  };
  if (doc.kind !== "moment" && !doc.title?.trim()) add("noTitle");
  if (doc.kind === "album" ? !doc.media?.length : !doc.content.replace(/[\s\u200b\ufeff]/g, "")) add("blank");
  if ((doc.kind === "post" || doc.kind === "album") && !doc.cover?.trim()) add("noCover");
  const origins = mediaProxyOrigins(env, url),
    bases = await mediaOrigins(env);
  const keyOf = (source: string) => mediaKeyFromUrl(source, bases, origins);
  const images = new Set(embeddedImages(doc));
  const objects = new Map<string, number>();
  const extra = [doc.cover, ...(doc.media ?? [])].join("\n");
  const sections = [doc.content, doc.description || ""];
  const body = sections.map(outsideExamples).join("\n");
  const publicSections = sections.map(text => outsideExamples(memberContent(text, false, false)));
  const publicPart = publicSections.join("\n");
  if (sections.some(malformedLogin)) add("malformedAccess");
  const publicRefs = new Set((extra + "\n" + publicPart).match(MEDIA_LINKS) || []);
  // Local static assets are valid references too, even though they are not
  // storage-proxy URLs. Respect the same visibility boundaries for both.
  for (const address of embeddedImages({ ...doc, content: publicSections[0], description: publicSections[1] })) {
    publicRefs.add(address);
  }
  for (const raw of [...(body.match(MEDIA_LINKS) || []), ...images]) {
    if (!raw) continue;
    const restricted = !!doc.restricted || !publicRefs.has(raw);
    const key = keyOf(raw);
    if (!key) {
      if (!images.has(raw)) continue;
      if (/^\/api\/(?:upload\/)?blob\//.test(raw) || !/^(?:https:\/\/|\/(?!\/))/i.test(raw)) add("invalid", raw);
      else if (restricted) add("externalPrivate", raw);
      continue;
    }
    if (
      key.length > 1024 ||
      /[\x00-\x1f\x7f\\]/.test(key) ||
      key.split("/").some(s => !s || s === "." || s === "..")
    ) {
      add("invalid", key);
      continue;
    }
    if (
      bases.some(base => raw.startsWith(base + "/") && !origins.some(origin => base.startsWith(origin + "/api/")))
    )
      add("rawBucket");
    if (!objects.has(key) && objects.size >= maxObjects) {
      add("tooMany");
      continue;
    }
    const flag = (objects.get(key) || 0) | (restricted ? 2 : 1);
    objects.set(key, flag);
    if (flag === 3) add("exposed", key);
  }
  // A cover or attachment that also appears in a login-only block grants
  // independent visibility outside that block.
  if (!doc.restricted && body !== publicPart) {
    const open = (extra + "\n" + publicPart).match(MEDIA_LINKS) || [];
    const freq = new Map<string, number>();
    for (const s of open) freq.set(s, (freq.get(s) || 0) + 1);
    for (const s of (extra + "\n" + body).match(MEDIA_LINKS) || []) {
      if (!freq.has(s)) continue;
      const n = freq.get(s)! - 1;
      freq.set(s, n);
      if (n < 0 && (keyOf(s) || images.has(s))) add("exposed", keyOf(s) || s);
    }
  }
  const adapters = new Map<string, ReturnType<typeof storageAdapter>>();
  const items = Array.from(objects.keys());
  if (items.length) {
    for (let i = 0; i < items.length; i += 4) {
      await Promise.all(
        items.slice(i, i + 4).map(async key => {
          try {
            const dest = parseStorageObjectKey(key);
            if (reservedPreview(dest.key)) return add("invalid", key);
            if (!adapters.has(dest.id)) adapters.set(dest.id, storageAdapter(env, dest.id));
            const adapter = await adapters.get(dest.id)!;
            if (!(await adapter.bucket.head(dest.key))) add("notFound", key);
            report.objects++;
          } catch {
            add("unavailable", key);
          }
        }),
      );
    }
    try {
      const { conflicts, complete } = await conflictingObjects(env.DB, doc, objects, keyOf);
      if (!complete) add("tooMany");
      for (const key of conflicts) add("mixed", key);
    } catch {
      add("notChecked");
    }
  }

  const slugs = new Set<string>();
  for (const m of body.matchAll(/(?:\]\(|href=["'])\/posts\/([^\s?#)"']+)/gi)) {
    if (slugs.size >= 35) {
      add("tooMany");
      break;
    }
    try {
      const slug = decodeURIComponent(m[1]).replace(/^\/+|\/+$/g, "");
      if (slug && slug.length <= 512) slugs.add(slug);
    } catch {
      add("invalid", m[1]);
    }
  }
  if (slugs.size) {
    const results = await checkPostPaths(env.DB, slugs);
    report.links = results.length;
    for (const { locked, path } of results) {
      if (locked === null) add("badLink", path);
      else if (locked) add("privateLink", path);
    }
  }
  return report;
}

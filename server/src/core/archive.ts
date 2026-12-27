import { reservedPostPaths } from "./post-paths";
import type { Env } from "../types";
import { tables } from "./content-lifecycle";
import {
  archivePageSize,
  archivePartLimit,
  type ArchiveKind,
  type ArchiveRecord,
  type BackupRow,
  type RestoreStatus,
} from "../../../shared/content-backup";
import { MEDIA_LINKS, mediaKeyFromUrl, encodeMediaKey, mediaProxyOrigins } from "./media-access";
import { mediaOrigins } from "./r2-config";
import { columns, photoColumns, needsNewPassword } from "./archive-format";
import { journalStatement } from "./journal";
import { digest, seal, unseal } from "./crypto";
import { validAccessPassword } from "../../../shared/content-access";

const targets = { ...tables, series: "series" };
const utf8 = new TextEncoder();
const millis = () => Math.floor(Date.now() / 1000);
const purpose = "Shirine content restore v1";

export async function restoreTicket(env: Env, actor: number, item: ArchiveRecord) {
  const fingerprint = await digest(JSON.stringify(item));
  return seal(JSON.stringify({ actor, fingerprint, expires: millis() + 3600 }), env, purpose);
}
export async function verifiedPreview(env: Env, actor: number, item: ArchiveRecord, ticket: unknown) {
  if (typeof ticket !== "string" || ticket.length > 1024) return false;
  try {
    const check = JSON.parse(await unseal(ticket, env, purpose));
    return (
      check.actor === actor &&
      check.expires > millis() &&
      check.fingerprint === (await digest(JSON.stringify(item)))
    );
  } catch {
    return false;
  }
}

// Convert historical bucket URLs and signed URLs to the site's stable proxy
// syntax before any text leaves the Worker. The backup endpoint never signs it.
export async function archivePage(env: Env, url: string, kind: ArchiveKind, after: number) {
  const db = env.DB;
  const bases = await mediaOrigins(env),
    origins = mediaProxyOrigins(env, url);
  const stable = (row: BackupRow) => {
    for (const [name, text] of Object.entries(row))
      if (typeof text === "string" && /(?:https?:|\/api\/)/.test(text)) {
        row[name] = text.replace(MEDIA_LINKS, s => {
          const key = mediaKeyFromUrl(s, bases, origins);
          return key ? "/api/blob/" + encodeMediaKey(key) : s;
        });
      }
    return row;
  };
  const mediaPolicy = kind === "post" || kind === "album";
  const projection = columns[kind].map(key => {
    if (key === "encrypted")
      return "(t.encrypted OR t.permission_type='password' OR coalesce(t.password,'')!='') encrypted";
    if (key === "published_at")
      return "CASE WHEN t.draft=0 THEN coalesce(t.published_at,t.created_at) ELSE t.published_at END published_at";
    if (key === "tags") return "coalesce(t.tags,'[]') tags";
    if (["mood", "location", "icon", "lang"].includes(key)) return `coalesce(t.${key},'') ${key}`;
    return "t." + key;
  });
  if (kind !== "page" && kind !== "series")
    projection.push(
      `coalesce((SELECT policy FROM discussion_threads WHERE ${kind}_id=t.id),${kind === "post" ? "CASE WHEN t.comment_enabled=0 THEN 'off' ELSE 'public' END" : "'public'"}) policy`,
    );
  const { results } = await db
    .prepare(
      `SELECT t.id,${projection.join(",")} FROM ${targets[kind]} t
    WHERE t.id>? AND NOT EXISTS(SELECT 1 FROM content_trash tr WHERE tr.kind=? AND tr.target_id=t.id)
    ORDER BY t.id LIMIT ?`,
    )
    .bind(after, kind, archivePageSize + 1)
    .all<BackupRow & { id: number; policy?: string }>();
  const records: ArchiveRecord[] = [];
  let used = 0;
  for (const { id, policy, ...fields } of results.slice(0, archivePageSize)) {
    if (mediaPolicy && fields.encrypted && fields.permission_type === "public")
      fields.permission_type = "password";
    const item: ArchiveRecord = { kind, id, record: stable(fields) };
    if (policy) item.policy = policy;
    if (kind === "album") {
      const lengths = await db
        .prepare(
          `SELECT coalesce(sum(100+length(CAST((url||coalesce(alt,'')||coalesce(title,'')||
        coalesce(description,'')||coalesce(tags,'')) AS BLOB))),0) total FROM album_photos WHERE album_id=?`,
        )
        .bind(id)
        .first<number>("total");
      if (Number(lengths) > archivePartLimit) throw new RangeError("album");
      const rows = await db
        .prepare(
          `SELECT url,created_at,coalesce(alt,'') alt,coalesce(title,'') title,
        coalesce(description,'') description,coalesce(tags,'[]') tags FROM album_photos
        WHERE album_id=? ORDER BY sort_order,id`,
        )
        .bind(id)
        .all<BackupRow>();
      item.photos = rows.results.map(stable);
    }
    if (kind === "series") {
      item.posts = (
        await db
          .prepare(
            `SELECT p.id,p.slug FROM series_posts s JOIN posts p ON p.id=s.post_id
        WHERE s.series_id=? AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='post' AND target_id=p.id)
        ORDER BY position`,
          )
          .bind(id)
          .all<{ id: number; slug: string }>()
      ).results;
    }
    const size = utf8.encode(JSON.stringify(item)).length;
    if (size > archivePartLimit) throw new RangeError(kind);
    if (used && used + size > 2_500_000) break;
    used += size;
    records.push(item);
  }
  return { records, after: records.length < results.length ? records.at(-1)?.id : null };
}

function postPaths(item: ArchiveRecord) {
  return reservedPostPaths([item.record.slug, item.record.alias, item.record.permalink]);
}

const pathCollision = `EXISTS(SELECT 1 FROM json_each(?) a JOIN posts p ON
  a.value IN (trim(p.slug,'/'),trim(p.alias,'/'),trim(p.permalink,'/'))) OR
  EXISTS(SELECT 1 FROM json_each(?) a JOIN post_redirects r ON r.path=a.value)`;
const seriesReady = `NOT EXISTS(SELECT 1 FROM json_each(?) j
  LEFT JOIN posts p ON p.id=json_extract(j.value,'$.id') AND p.slug=json_extract(j.value,'$.slug')
  LEFT JOIN series_posts s ON s.post_id=p.id LEFT JOIN content_trash t ON t.kind='post' AND t.target_id=p.id
  WHERE p.id IS NULL OR p.draft!=1 OR s.series_id IS NOT NULL OR t.target_id IS NOT NULL)
  AND (SELECT COUNT(*) FROM series)<200`;

// An imported draft must never take a live photo or audio track offline.
// Use bound data and two small compound selects (D1 permits five terms).
// The same guard runs inside the insert, closing the gap after preview.
// Common file names can be prefixes, e.g. scene.png and scene.png.webp.
// Match the end of a URL or a query/hash boundary, with a conservative
// fallback when the same candidate recurs later in the source.
const liveMedia = `NOT EXISTS(
  WITH documents(source) AS (
    SELECT coalesce(image,'')||char(10)||content FROM posts WHERE draft=0
    UNION ALL SELECT coalesce(images,'')||char(10)||coalesce(video,'')||char(10)||content FROM moments WHERE draft=0
    UNION ALL SELECT content FROM pages WHERE draft=0
    UNION ALL SELECT cover FROM albums WHERE draft=0
    UNION ALL SELECT url FROM album_photos p JOIN albums a ON a.id=p.album_id WHERE a.draft=0
  ), profiles(source) AS (
    SELECT avatar FROM users UNION ALL SELECT avatar FROM friends WHERE accepted=1
    UNION ALL SELECT value FROM site_configs
  ), paths AS (SELECT value AS path FROM json_each(?)), sources AS (
    SELECT source FROM documents UNION ALL SELECT source FROM profiles
  ), hits AS (
    SELECT path,substr(source,instr(source,path)+length(path)) tail
    FROM sources CROSS JOIN paths WHERE instr(source,path)>0
      OR (instr(path,'%')>0 AND instr(lower(source),lower(path))>0)
  )
  SELECT 1 FROM hits WHERE instr(path,'%')>0 OR tail='' OR unicode(tail)<=32
    OR unicode(tail) IN (34,35,39,40,41,60,62,63,91,92,93) OR instr(tail,path)>0
)`;

export async function archiveCheck(env: Env, url: string) {
  const bases = await mediaOrigins(env),
    origins = mediaProxyOrigins(env, url);
  return (item: ArchiveRecord) => {
    const guard: string[] = [],
      extra: string[] = [];
    const { kind, record } = item;
    if (kind === "series") {
      guard.push(seriesReady);
      extra.push(JSON.stringify(item.posts));
    } else if (kind === "post") {
      guard.push("NOT (" + pathCollision + ")");
      extra.push(postPaths(item), postPaths(item));
    } else if (kind === "moment") {
      guard.push("NOT EXISTS(SELECT 1 FROM moments WHERE content=?)");
      extra.push(String(record.content));
    }
    const paths = new Set<string>();
    for (const field of [
      record.image,
      record.content,
      record.images,
      record.video,
      record.cover,
      ...(item.photos?.map(p => p.url) ?? []),
    ]) {
      if (typeof field !== "string") continue;
      for (const [raw] of field.matchAll(MEDIA_LINKS)) {
        const key = mediaKeyFromUrl(raw, bases, origins);
        if (!key) continue;
        paths.add("/" + key);
        paths.add("/" + encodeMediaKey(key));
        paths.add("/" + key.split("/").map(encodeURIComponent).join("/"));
      }
    }
    const media = paths.size ? JSON.stringify([...paths]) : "";
    if (media) {
      guard.push(liveMedia);
      extra.push(media);
    }
    return { where: guard.length ? " WHERE " + guard.join(" AND ") : "", extra, media };
  };
}
type ImportGuard = ReturnType<Awaited<ReturnType<typeof archiveCheck>>>;
export async function assessRecord(
  db: D1Database,
  item: ArchiveRecord,
  checks: ImportGuard,
): Promise<RestoreStatus> {
  const { kind, id, record: r } = item,
    table = targets[kind];
  const same =
    kind === "post"
      ? pathCollision
      : kind === "moment"
        ? "EXISTS(SELECT 1 FROM moments WHERE content=?)"
        : kind === "series"
          ? "EXISTS(SELECT 1 FROM series WHERE title=?)"
          : `EXISTS(SELECT 1 FROM ${table} WHERE slug=?)`;
  const keys =
    kind === "post"
      ? [postPaths(item), postPaths(item)]
      : [kind === "moment" ? r.content : kind === "series" ? r.title : r.slug];
  const status = await db
    .prepare(
      `SELECT CASE WHEN EXISTS(SELECT 1 FROM ${table} WHERE id=?) THEN 'existing'
    WHEN ${same} THEN 'occupied' ELSE 'ready' END status`,
    )
    .bind(id, ...keys)
    .first<RestoreStatus>("status");
  if (status !== "ready") return status ?? "invalid";
  if (
    kind === "series" &&
    !(await db
      .prepare("SELECT 1 present WHERE " + seriesReady)
      .bind(JSON.stringify(item.posts))
      .first())
  )
    return "missing";
  if (
    checks.media &&
    (utf8.encode(checks.media).length > 1_950_000 ||
      !(await db
        .prepare("SELECT 1 present WHERE " + liveMedia)
        .bind(checks.media)
        .first()))
  )
    return "review";
  return needsNewPassword(item) ? "protected" : "ready";
}

// Insert only, in a single atomic batch per record. Even a race with another
// administrator cannot overwrite an existing row. No incoming column names
// are interpolated into statements.
export async function restoreRecord(
  db: D1Database,
  actor: number,
  item: ArchiveRecord,
  password: unknown,
  checks: ImportGuard,
) {
  const { kind, id, record: r } = item;
  const data: BackupRow = { id };
  for (const key of columns[kind]) if (Object.hasOwn(r, key)) data[key] = r[key];
  if (kind !== "series") {
    data.draft = 1;
    data.uid = actor;
  } else data.version = crypto.randomUUID();
  if (kind === "post") data.comment_enabled = item.policy === "off" ? 0 : 1;
  if (needsNewPassword(item)) {
    if (!validAccessPassword(password) || !password.trim()) return "protected";
    data.password = password.trim();
    data.password_version = Math.floor(Date.now() / 1000);
  }
  const fields = Object.keys(data);
  const { where: guard, extra } = checks;
  const statements = [
    db
      .prepare(`INSERT INTO ${targets[kind]}(${fields.join(",")}) SELECT ${fields.map(() => "?")}${guard}`)
      .bind(...Object.values(data), ...extra),
  ];
  // The guard above may skip a row. Dependent writes must not run on an
  // existing record, even if it was inserted between preview and restore.
  if (kind === "post" || kind === "moment" || kind === "album") {
    statements.push(
      db
        .prepare(
          `INSERT INTO discussion_threads(key,policy,${kind}_id)
      SELECT ?,?,? WHERE changes()=1`,
        )
        .bind(kind + ":" + id, item.policy, id),
    );
  }
  if (kind === "album" && item.photos?.length) {
    // Convert JSON in SQLite in bounded groups, with no per-photo round trip.
    let rows: BackupRow[] = [],
      length = 0,
      start = 0;
    const flush = () => {
      const json = JSON.stringify(rows);
      statements.push(
        db
          .prepare(
            `INSERT INTO album_photos(album_id,sort_order,${photoColumns.join(",")})
        SELECT ?,?+key,${photoColumns.map(k => "json_extract(value,'$." + k + "')").join(",")} FROM json_each(?) WHERE changes()>0`,
          )
          .bind(id, start, json),
      );
      start += rows.length;
      rows = [];
      length = 0;
    };
    for (const row of item.photos) {
      const n = utf8.encode(JSON.stringify(row)).length + 1;
      if (n > 1_950_000) return "invalid";
      if (length + n + 24 > 1_950_000) flush();
      rows.push({ created_at: millis(), ...row });
      length += n + 24;
    }
    if (rows.length) flush();
  }
  if (kind === "series")
    statements.push(
      db
        .prepare(
          `INSERT INTO series_posts(series_id,post_id,position)
    SELECT ?,json_extract(value,'$.id'),key FROM json_each(?) WHERE EXISTS(SELECT 1 FROM series WHERE id=? AND version=?)`,
        )
        .bind(id, JSON.stringify(item.posts), id, data.version),
    );
  if (kind === "series")
    statements.push(
      db
        .prepare(
          "INSERT INTO change_journal(actor,kind,target_id,action,changes_json) SELECT ?,'series',id,'import','[]' FROM series WHERE id=? AND version=?",
        )
        .bind(actor, id, data.version),
    );
  else statements.push(journalStatement(db, actor, kind, id, "import", [], true));
  const [written] = await db.batch(statements);
  return written.meta.changes ? "restored" : "changed";
}

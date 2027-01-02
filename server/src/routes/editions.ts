import { desk } from "./desk";
import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { requireAdmin, requireEditor } from "../core/middleware";
import { checkPublication, validPublication } from "../core/publication-check";
import { storedPublication } from "../core/publication-document";
import { publicationBlockers } from "../../../shared/publication-check";
import { health } from "./health";
import { archives } from "./archives";
import { positiveId } from "../core/positive-id";
import { contentKind, restoreDraft, retention, tables, type Kind } from "../core/content-lifecycle";
import { editionPage, editionWindow } from "../core/edition-cursor";
import { changesBetween, journalStatement } from "../core/journal";
import { incidentBotKey } from "../core/operations";
import { readBot, validBot } from "../core/notifications";
import { readEmailConfig } from "../core/email-config";

export const editions = new Hono<{ Bindings: Env; Variables: Variables }>();
editions.route("/desk",desk);
editions.route("/backup", archives);
editions.route("/health", health);
const changed = { success: false, code: "CHANGED", error: "内容或排期已变更，请刷新后再操作" };
const invalid = { success: false, error: "参数无效" };

editions.get("/incidents", requireAdmin, async c => {
  const [events, mail, bot] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT category,last_at lastAt,count,delivery FROM site_incidents ORDER BY last_at DESC"),
    c.env.DB.prepare("SELECT 1 FROM incident_mail WHERE user_id=?").bind(c.get("user")!.id),
    c.env.DB.prepare("SELECT 1 FROM system_configs WHERE key=? AND value='1'").bind(incidentBotKey),
  ]);
  return c.json({
    success: true,
    data: events.results,
    email: !!mail.results.length,
    feishu: !!bot.results.length,
  });
});
editions.put("/incidents", requireAdmin, async c => {
  const data = await c.req.json().catch(() => null);
  if (typeof data?.email !== "boolean" || typeof data.feishu !== "boolean") return c.json(invalid, 400);
  const db = c.env.DB,
    id = c.get("user")!.id;
  if (
    data.email &&
    (!(await readEmailConfig(c.env)).notificationsEnabled ||
      !(await db
        .prepare(
          "SELECT 1 FROM verified_emails v JOIN users u ON u.id=v.user_id WHERE u.id=? AND v.email=lower(u.email)",
        )
        .bind(id)
        .first()))
  )
    return c.json({ success: false, error: "请先开启邮件通知并验证本账号的邮箱" }, 400);
  if (data.feishu && !validBot((await readBot(c.env)).hook))
    return c.json({ success: false, error: "请先配置飞书机器人" }, 400);
  await db.batch([
    db
      .prepare(
        data.email
          ? "INSERT OR IGNORE INTO incident_mail(user_id) VALUES(?)"
          : "DELETE FROM incident_mail WHERE user_id=?",
      )
      .bind(id),
    db
      .prepare(
        "INSERT INTO system_configs(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=unixepoch()",
      )
      .bind(incidentBotKey, data.feishu ? "1" : "0"),
  ]);
  return c.json({ success: true });
});
const accepts = (v: unknown) => typeof v === "string" && v.length <= 64;
const label = `CASE a.kind WHEN 'post' THEN (SELECT title FROM posts WHERE id=a.target_id)
  WHEN 'album' THEN (SELECT title FROM albums WHERE id=a.target_id)
  WHEN 'moment' THEN (SELECT substr(content,1,80) FROM moments WHERE id=a.target_id)
  ELSE (SELECT title FROM pages WHERE id=a.target_id) END`;

editions.get("/trash", requireAdmin, async c => {
  const page = editionWindow("trash", c.req.query("cursor"), c.req.query("offset"));
  if (!page) return c.json(invalid, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT a.kind,a.target_id id,a.version,substr(${label},1,140) title,
    a.removed_at removedAt,a.removed_at+? expiresAt,u.username,
    (SELECT count(*) FROM discussion_comments WHERE thread_key=a.kind||':'||a.target_id AND deleted=0) comments,
    CASE a.kind WHEN 'album' THEN (SELECT count(*) FROM album_unlocks WHERE album_id=a.target_id)
    WHEN 'post' THEN (SELECT count(*) FROM post_unlocks WHERE post_id=a.target_id) ELSE 0 END receipts
    FROM content_trash a LEFT JOIN users u ON u.id=a.actor WHERE a.removed_at>unixepoch()-?
    ${page.clause} ORDER BY a.removed_at DESC,a.kind,a.target_id DESC LIMIT 31 OFFSET ?`,
  )
    .bind(retention, retention, ...page.values, page.offset)
    .all<{ kind: Kind; id: number; removedAt: number }>();
  return c.json(editionPage(results));
});

editions.post("/trash/restore", requireAdmin, async c => {
  const body = await c.req.json().catch(() => null);
  if (!body || !contentKind(body.kind) || !Number.isSafeInteger(body.id) || !accepts(body.version))
    return c.json(invalid, 400);
  return (await restoreDraft(c.env.DB, body.kind, body.id, c.get("user")!.id, body.version))
    ? c.json({ success: true })
    : c.json(changed, 409);
});

editions.get("/journal", requireAdmin, async c => {
  const before = positiveId(c.req.query("before")) || Number.MAX_SAFE_INTEGER;
  const { results } = await c.env.DB.prepare(
    `SELECT j.id,j.kind,j.target_id targetId,j.action,j.changes_json payload,
    j.created_at createdAt,u.username FROM change_journal j LEFT JOIN users u ON u.id=j.actor
    WHERE j.id<? ORDER BY j.id DESC LIMIT 31`,
  )
    .bind(before)
    .all<{ id: number; payload: string }>();
  return c.json({
    success: true,
    more: results.length > 30,
    data: results.slice(0, 30).map(({ payload, ...rest }) => ({ ...rest, changes: JSON.parse(payload) })),
  });
});

editions.post("/check", requireEditor, async c => {
  const input = await c.req.json().catch(() => null);
  let doc = input;
  if (input?.stored === true) {
    if (!Number.isSafeInteger(input.id) || (input.kind !== "post" && input.kind !== "moment"))
      return c.json(invalid, 400);
    const saved = await storedPublication(c.env.DB, input.kind, input.id);
    if (!saved || input.revision !== saved.revision) return c.json(changed, 409);
    doc = saved.doc;
  }
  if (!validPublication(doc)) return c.json(invalid, 400);
  return c.json({ success: true, data: await checkPublication(c.env, c.req.url, doc) });
});

type Draft = {
  id: number;
  revision: string;
  kind: "post" | "moment";
  title: string;
  updatedAt: number;
  version: string;
  issue: string;
  dueAt: number | null;
};
editions.get("/schedule", requireEditor, async c => {
  const page = editionWindow("schedule", c.req.query("cursor"), c.req.query("offset"));
  if (!page) return c.json(invalid, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT d.*,s.due_at dueAt,coalesce(s.version,'') version,
    coalesce(s.issue,'') issue,coalesce(v.revision,'') revision FROM (
      SELECT id,'post' kind,substr(title,1,120) title,updated_at updatedAt FROM posts WHERE draft=1
      UNION ALL SELECT id,'moment',substr(content,1,120),updated_at FROM moments WHERE draft=1
    ) d LEFT JOIN publication_schedule s ON d.kind=s.kind AND d.id=s.target_id
    LEFT JOIN draft_versions v ON v.kind=d.kind AND v.target_id=d.id
    WHERE NOT EXISTS(SELECT 1 FROM content_trash WHERE kind=d.kind AND target_id=d.id)
    ${page.clause} ORDER BY s.due_at IS NULL,s.due_at,updatedAt DESC,d.kind,d.id DESC LIMIT 31 OFFSET ?`,
  )
    .bind(...page.values, page.offset)
    .all<Draft>();
  return c.json(editionPage(results));
});

editions.put("/schedule", requireEditor, async c => {
  const body = await c.req.json().catch(() => null);
  if (
    !body ||
    (body.kind !== "post" && body.kind !== "moment") ||
    !Number.isSafeInteger(body.id) ||
    !accepts(body.version) ||
    !accepts(body.revision) ||
    !Number.isSafeInteger(body.updatedAt)
  )
    return c.json(invalid, 400);
  const { id, dueAt, version, updatedAt } = body;
  const kind: "post" | "moment" = body.kind;
  const db = c.env.DB,
    actor = c.get("user")!.id;
  const now = Math.floor(Date.now() / 1000);
  if (dueAt !== null && (!Number.isSafeInteger(dueAt) || dueAt <= now || dueAt > now + 366 * 86400))
    return c.json({ success: false, error: "请选择未来一年内的发布时间" }, 400);
  if (dueAt !== null) {
    const saved = await storedPublication(db, kind, id);
    if (!saved || saved.revision !== body.revision) return c.json(changed, 409);
    const issues = publicationBlockers(saved.doc);
    if (issues.length) return c.json({ success: false, code: "PREFLIGHT", issues, error: "请先修复草稿中未通过的必检项" }, 400);
  }
  const prev = await db
    .prepare("SELECT due_at due FROM publication_schedule WHERE kind=? AND target_id=?")
    .bind(kind, id)
    .first<number>("due");
  const nextVersion = crypto.randomUUID();
  const write =
    dueAt === null
      ? db
          .prepare("DELETE FROM publication_schedule WHERE kind=? AND target_id=? AND version=?")
          .bind(kind, id, version)
      : db
          .prepare(
            `INSERT INTO publication_schedule(kind,target_id,actor,due_at,version)
      SELECT ?,id,?,?,? FROM ${tables[kind]} WHERE id=? AND updated_at=? AND draft=1 AND length(trim(content))>0
        AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind=? AND target_id=?)
        AND coalesce((SELECT revision FROM draft_versions WHERE kind=? AND target_id=?),'')=?
        AND coalesce((SELECT version FROM publication_schedule WHERE kind=? AND target_id=?),'')=?
      ON CONFLICT(kind,target_id) DO UPDATE SET actor=excluded.actor,due_at=excluded.due_at,version=excluded.version,issue=''`,
          )
          .bind(
            kind,
            actor,
            dueAt,
            nextVersion,
            id,
            updatedAt,
            kind,
            id,
            kind,
            id,
            body.revision,
            kind,
            id,
            version,
          );
  const [result] = await db.batch([
    write,
    journalStatement(
      db,
      actor,
      kind,
      id,
      dueAt === null ? "cancel" : "schedule",
      [{ key: "dueAt", before: prev, after: dueAt }],
      true,
    ),
  ]);
  if (!result.meta.changes) return c.json(changed, 409);
  return c.json({ success: true, version: dueAt === null ? "" : nextVersion });
});

editions.get("/catalog", requireEditor, async c => {
  const { results } = await c.env.DB.prepare(
    `SELECT id,substr(title,1,180) title,draft FROM posts
    WHERE NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='post' AND target_id=posts.id)
    ORDER BY created_at DESC,id DESC LIMIT 5000`,
  ).all();
  return c.json({ success: true, data: results });
});

const seriesProjection = `SELECT id,title,summary,version,
    (SELECT json_group_array(post_id) FROM (SELECT post_id FROM series_posts WHERE series_id=s.id ORDER BY position)) posts
    FROM series s`;
editions.get("/series", requireEditor, async c => {
  const { results } = await c.env.DB.prepare(seriesProjection + " ORDER BY title LIMIT 200").all<{
    posts: string;
  }>();
  return c.json({ success: true, data: results.map(({ posts, ...s }) => ({ ...s, posts: JSON.parse(posts) })) });
});

editions.put("/series", requireEditor, async c => {
  const data = await c.req.json().catch(() => null);
  if (
    !data ||
    !Number.isSafeInteger(data.id) ||
    data.id < 0 ||
    !accepts(data.version) ||
    typeof data.title !== "string" ||
    !data.title.trim() ||
    data.title.length > 80 ||
    typeof data.summary !== "string" ||
    data.summary.length > 320 ||
    !Array.isArray(data.posts) ||
    data.posts.length > 300 ||
    new Set(data.posts).size !== data.posts.length ||
    data.posts.some((n: unknown) => typeof n !== "number" || !Number.isSafeInteger(n) || n < 1)
  )
    return c.json(invalid, 400);
  const { id, version, posts, summary } = data,
    title = data.title.trim();
  const db = c.env.DB,
    nextVersion = crypto.randomUUID(),
    keys = JSON.stringify(posts);
  const before = id
    ? await db
        .prepare(seriesProjection + " WHERE id=? AND version=?")
        .bind(id, version)
        .first<{ title: string; summary: string; posts: string }>()
    : null;
  if (id && !before) return c.json(changed, 409);
  const changes = await changesBetween(before || {}, { title, summary, posts: keys });
  // A trashed post retains its original position on recovery. It may stay
  // in this series while other posts are edited, but cannot be added anew.
  const ready = `NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN posts p ON p.id=j.value
      LEFT JOIN content_trash t ON t.kind='post' AND t.target_id=p.id
      LEFT JOIN series_posts prior ON prior.post_id=p.id AND prior.series_id=?
      WHERE p.id IS NULL OR (t.target_id IS NOT NULL AND prior.post_id IS NULL))`;
  const write = id
    ? db
        .prepare(
          `UPDATE series SET title=?,summary=?,version=?,updated_at=unixepoch()
      WHERE id=? AND version=? AND ${ready}`,
        )
        .bind(title, summary, nextVersion, id, version, keys, id)
    : db
        .prepare(
          `INSERT INTO series(title,summary,version) SELECT ?,?,? WHERE (SELECT count(*) FROM series)<200 AND ${ready}`,
        )
        .bind(title, summary, nextVersion, keys, id);
  // A new random version scopes every statement to this successful write.
  const items = `SELECT id FROM series WHERE version=?`;
  try {
    const [saved] = await db.batch([
      write,
      db.prepare(`DELETE FROM series_posts WHERE series_id IN (${items})`).bind(nextVersion),
      db
        .prepare(
          `INSERT INTO series_posts(series_id,post_id,position)
        SELECT s.id,j.value,j.key FROM series s,json_each(?) j WHERE s.version=?`,
        )
        .bind(keys, nextVersion),
      db
        .prepare(
          `INSERT INTO change_journal(actor,kind,target_id,action,changes_json)
        SELECT ?,'series',id,?,? FROM series WHERE version=?`,
        )
        .bind(c.get("user")!.id, id ? "edit" : "create", JSON.stringify(changes), nextVersion),
    ]);
    if (!saved.meta.changes) return c.json(changed, 409);
    return c.json({ success: true, id: id || saved.meta.last_row_id, version: nextVersion });
  } catch (error) {
    if (String(error).includes("UNIQUE"))
      return c.json({ success: false, error: "专栏重名，或文章已属于其他专栏" }, 409);
    throw error;
  }
});

editions.delete("/series/:id", requireAdmin, async c => {
  const id = positiveId(c.req.param("id")),
    version = c.req.query("version");
  if (!id || !version || !accepts(version)) return c.json(invalid, 400);
  const [row] = await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM series WHERE id=? AND version=?").bind(id, version),
    journalStatement(c.env.DB, c.get("user")!.id, "series", id, "remove", [], true),
  ]);
  return row.meta.changes ? c.json({ success: true }) : c.json(changed, 409);
});

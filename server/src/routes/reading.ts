import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { matchReader, requireAuth } from "../core/middleware";
import { getDb, schema } from "../db";
import { eq } from "drizzle-orm";
import { positiveId } from "../core/positive-id";
import { resolvePostAccess, extractPostGrant } from "../core/content-access";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { momentSummary } from "../../../shared/content-summary";

export const readingRouter = new Hono<{ Bindings: Env; Variables: Variables }>();
const invalid = { success: false, error: "无效的阅读记录" };
const missing = { success: false, error: "内容已不可用" };
const pageSize = 25;
const content = { post: "posts", moment: "moments", album: "albums" } as const;
type Kind = keyof typeof content;
const validKind = (name: unknown): name is Kind => typeof name === "string" && Object.hasOwn(content, name);
const validFolder = (name: unknown): name is string =>
  typeof name === "string" && name.length <= 48 && !/[\x00-\x1f\x7f]/.test(name);
const paged = <T,>(data: T[]) => ({ success: true, data: data.slice(0, pageSize), more: data.length > pageSize });
const offsetOf = (query?: string) => Math.min(positiveId(query) ?? 0, 1_000_000);

// Only labels already present in the public directory are selected. Every link
// leads to the regular reader route, including all login/password/points gates.
readingRouter.get("/series/:post", async c => {
  const post = positiveId(c.req.param("post"));
  if (!post) return c.json(invalid, 400);
  const series = await c.env.DB.prepare(
    `SELECT s.id,s.title,s.summary FROM series s
    JOIN series_posts sp ON sp.series_id=s.id JOIN posts p ON sp.post_id=p.id WHERE p.id=? AND p.draft=0`,
  )
    .bind(post)
    .first<{ id: number; title: string; summary: string }>();
  if (!series) return c.json({ success: true, data: null });
  const { results } = await c.env.DB.prepare(
    `SELECT p.id,substr(p.title,1,160) title,substr(p.slug,1,512) slug FROM posts p
    JOIN series_posts sp ON sp.post_id=p.id WHERE sp.series_id=? AND p.draft=0 ORDER BY sp.position LIMIT 300`,
  )
    .bind(series.id)
    .all<{ id: number }>();
  return c.json({
    success: true,
    data: results.some(row => row.id === post) ? { ...series, posts: results } : null,
  });
});

readingRouter.use("*", requireAuth, matchReader);
readingRouter.use("*", async (c, next) => {
  if (c.req.method === "GET") return next();
  return authAttemptBudget(120, 60, "reading-write")(c, next);
});

readingRouter.get("/account/:tab", async c => {
  const user = c.get("user")!;
  if (user.role !== "user") return c.json({ success: false }, 403);
  const db = c.env.DB,
    offset = offsetOf(c.req.query("offset"));
  if (c.req.param("tab") === "ledger") {
    const { results } = await db
      .prepare(
        `SELECT id,type,amount,balance_after balance,created_at createdAt
      FROM point_transactions WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?`,
      )
      .bind(user.id, pageSize + 1, offset)
      .all();
    return c.json(paged(results));
  }
  if (c.req.param("tab") !== "unlocks") return c.json(invalid, 400);
  const { results } = await db
    .prepare(
      `SELECT * FROM (
    SELECT 'post' kind,p.id,substr(p.title,1,160) title,substr(p.slug,1,512) slug,r.points_spent cost,r.created_at createdAt
      FROM post_unlocks r JOIN posts p ON p.id=r.post_id WHERE r.user_id=? AND p.draft=0
    UNION ALL SELECT 'album',a.id,substr(a.title,1,160),substr(a.slug,1,512),r.points_spent,r.created_at
      FROM album_unlocks r JOIN albums a ON a.id=r.album_id WHERE r.user_id=? AND a.draft=0 AND a.hidden=0)
    ORDER BY createdAt DESC,kind,id DESC LIMIT ? OFFSET ?`,
    )
    .bind(user.id, user.id, pageSize + 1, offset)
    .all();
  return c.json(paged(results));
});

const followsUpdate = `FROM publication_events e
  LEFT JOIN posts p ON e.kind='post' AND e.target_id=p.id AND p.draft=0
  LEFT JOIN moments m ON e.kind='moment' AND e.target_id=m.id AND m.draft=0
  LEFT JOIN series_posts sp ON sp.post_id=p.id
  JOIN reader_follows f ON f.user_id=? AND e.id>f.since_id AND
    ((f.kind='post' AND f.target_id=p.id) OR (f.kind='posts' AND p.id IS NOT NULL)
    OR (f.kind='moments' AND m.id IS NOT NULL) OR (f.kind='series' AND f.target_id=sp.series_id))`;
readingRouter.get("/unread", async c => {
  const flag = await c.env.DB.prepare(`SELECT 1 ${followsUpdate} WHERE e.id>f.seen_id LIMIT 1`)
    .bind(c.get("user")!.id)
    .first();
  return c.json({ success: true, unread: !!flag });
});

type Label = { kind: Kind; title: string };
const safeLabels = <T extends Label>(rows: T[]) =>
  rows.map(row => (row.kind === "moment" ? { ...row, title: momentSummary(row.title) } : row));
readingRouter.get("/updates", async c => {
  const { results } = await c.env.DB.prepare(
    `SELECT e.id event,e.kind,e.target_id id,e.created_at createdAt,
    coalesce(substr(p.title,1,160),substr(m.content,1,480)) title,substr(p.slug,1,512) slug,
    max(e.id>f.seen_id) unread ${followsUpdate} WHERE e.id<? GROUP BY e.id ORDER BY e.id DESC LIMIT ?`,
  )
    .bind(c.get("user")!.id, positiveId(c.req.query("before")) ?? Number.MAX_SAFE_INTEGER, pageSize + 1)
    .all<Label>();
  return c.json(paged(safeLabels(results)));
});

readingRouter.put("/seen", async c => {
  const { through } = (await c.req.json().catch(() => null)) ?? {};
  if (!Number.isSafeInteger(through) || through < 1) return c.json(invalid, 400);
  await c.env.DB.prepare(
    `UPDATE reader_follows SET seen_id=max(seen_id,min(?,coalesce((SELECT max(id) FROM publication_events),0)))
    WHERE user_id=?`,
  )
    .bind(through, c.get("user")!.id)
    .run();
  return c.json({ success: true });
});

readingRouter.get("/following", async c => {
  const { results } = await c.env.DB.prepare(
    `SELECT f.kind,f.target_id id,
    coalesce(substr(p.title,1,160),s.title,'') title,substr(coalesce(p.slug,first.slug),1,512) slug
    FROM reader_follows f LEFT JOIN posts p ON f.kind='post' AND p.id=f.target_id AND p.draft=0
    LEFT JOIN series s ON f.kind='series' AND f.target_id=s.id
    LEFT JOIN posts first ON first.id=(SELECT sp.post_id FROM series_posts sp JOIN posts active ON active.id=sp.post_id
      WHERE sp.series_id=s.id AND active.draft=0 ORDER BY sp.position LIMIT 1)
    WHERE f.user_id=? ORDER BY f.kind,f.target_id LIMIT ? OFFSET ?`,
  )
    .bind(c.get("user")!.id, pageSize + 1, offsetOf(c.req.query("offset")))
    .all();
  return c.json(paged(results));
});

readingRouter.put("/follow", async c => {
  const { kind, id, enabled } = (await c.req.json().catch(() => null)) ?? {};
  if (
    typeof enabled !== "boolean" ||
    !Number.isSafeInteger(id) ||
    !["post", "series", "posts", "moments"].includes(kind) ||
    (kind === "post" || kind === "series" ? id < 1 : id !== 0)
  )
    return c.json(invalid, 400);
  const user = c.get("user")!.id,
    db = c.env.DB;
  if (!enabled) {
    await db
      .prepare("DELETE FROM reader_follows WHERE user_id=? AND kind=? AND target_id=?")
      .bind(user, kind, id)
      .run();
  } else {
    const exists =
      kind === "series"
        ? "SELECT 1 FROM series_posts sp JOIN posts p ON p.id=sp.post_id WHERE sp.series_id=? AND p.draft=0"
        : kind === "post"
          ? "SELECT 1 FROM posts WHERE id=? AND draft=0"
          : "SELECT 1 WHERE ?=0";
    const row = await db
      .prepare(
        `INSERT INTO reader_follows(user_id,kind,target_id,since_id,seen_id)
      SELECT ?,?,?,n,n FROM (SELECT coalesce(max(id),0) n FROM publication_events) WHERE EXISTS(${exists})
      AND (SELECT count(*) FROM reader_follows WHERE user_id=?)<500
      ON CONFLICT(user_id,kind,target_id) DO UPDATE SET target_id=excluded.target_id`,
      )
      .bind(user, kind, id, id, user)
      .run();
    if (!row.meta.changes) return c.json(missing, 409);
  }
  return c.json({ success: true });
});

readingRouter.get("/saved", async c => {
  const folder = c.req.query("folder");
  if (folder !== undefined && !validFolder(folder)) return c.json(invalid, 400);
  const uid = c.get("user")!.id;
  const { results } = await c.env.DB.prepare(
    `SELECT r.kind,r.target_id id,r.folder,r.saved_at createdAt,
    coalesce(substr(p.title,1,160),substr(a.title,1,160),substr(m.content,1,480),'') title,
    substr(coalesce(p.slug,a.slug),1,512) slug,coalesce(p.id,a.id,m.id) available
    FROM reader_saves r
    LEFT JOIN posts p ON r.kind='post' AND p.id=r.target_id AND p.draft=0
    LEFT JOIN albums a ON r.kind='album' AND a.id=r.target_id AND a.draft=0 AND a.hidden=0
    LEFT JOIN moments m ON r.kind='moment' AND m.id=r.target_id AND m.draft=0
    WHERE r.user_id=? AND (? IS NULL OR r.folder=?) ORDER BY r.saved_at DESC,r.kind,r.target_id DESC LIMIT ? OFFSET ?`,
  )
    .bind(uid, folder ?? null, folder ?? null, pageSize + 1, offsetOf(c.req.query("offset")))
    .all<Label>();
  return c.json(paged(safeLabels(results)));
});

// One reader state request per visible page, including long lists of moments.
readingRouter.get("/state", async c => {
  const uid = c.get("user")!.id,
    db = c.env.DB;
  const [saved, follows, position] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT kind,target_id id,folder FROM reader_saves WHERE user_id=? LIMIT 2000").bind(uid),
    db.prepare("SELECT kind,target_id id FROM reader_follows WHERE user_id=? LIMIT 500").bind(uid),
    db
      .prepare("SELECT r.percent FROM reading_positions r JOIN posts p ON p.id=r.post_id WHERE r.user_id=? AND r.post_id=? AND p.draft=0")
      .bind(uid, positiveId(c.req.query("post")) || 0),
  ]);
  return c.json({
    success: true,
    userId: uid,
    saved: saved.results,
    follows: follows.results,
    percent: position.results[0]?.percent ?? 0,
  });
});

readingRouter.put("/saved", async c => {
  const { id, kind, folder = "", enabled } = (await c.req.json().catch(() => null)) ?? {};
  if (
    !validKind(kind) ||
    !Number.isSafeInteger(id) ||
    id < 1 ||
    typeof enabled !== "boolean" ||
    !validFolder(folder)
  )
    return c.json(invalid, 400);
  const uid = c.get("user")!.id,
    db = c.env.DB;
  if (!enabled)
    await db
      .prepare("DELETE FROM reader_saves WHERE user_id=? AND kind=? AND target_id=?")
      .bind(uid, kind, id)
      .run();
  else {
    const write = await db
      .prepare(
        `INSERT INTO reader_saves(user_id,kind,target_id,folder)
      SELECT ?,?,id,? FROM ${content[kind]} WHERE id=? AND draft=0 ${kind === "album" ? "AND hidden=0" : ""}
      AND ((SELECT count(*) FROM reader_saves WHERE user_id=?)<2000 OR
      EXISTS(SELECT 1 FROM reader_saves WHERE user_id=? AND kind=? AND target_id=?))
      ON CONFLICT(user_id,kind,target_id) DO UPDATE SET folder=excluded.folder`,
      )
      .bind(uid, kind, folder.trim(), id, uid, uid, kind, id)
      .run();
    if (!write.meta.changes) return c.json(missing, 409);
  }
  return c.json({ success: true });
});

readingRouter.get("/progress", async c => {
  const { results } = await c.env.DB.prepare(
    `SELECT p.id,'post' kind,substr(p.title,1,160) title,substr(p.slug,1,512) slug,
    r.percent,r.updated_at createdAt FROM reading_positions r JOIN posts p ON r.post_id=p.id
    WHERE r.user_id=? AND p.draft=0 ORDER BY r.updated_at DESC,p.id DESC LIMIT ? OFFSET ?`,
  )
    .bind(c.get("user")!.id, pageSize + 1, offsetOf(c.req.query("offset")))
    .all();
  return c.json(paged(results));
});

readingRouter.put("/progress", async c => {
  const { id, percent } = (await c.req.json().catch(() => null)) ?? {};
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isInteger(percent) || percent < 0 || percent > 100)
    return c.json(invalid, 400);
  const user = c.get("user")!,
    db = getDb(c.env.DB);
  if (percent === 0) {
    await c.env.DB.prepare("DELETE FROM reading_positions WHERE user_id=? AND post_id=?").bind(user.id, id).run();
    return c.json({ success: true });
  }
  const post = await db.query.posts.findFirst({
    where: eq(schema.posts.id, id),
    columns: {
      id: true,
      uid: true,
      permissionType: true,
      draft: true,
      password: true,
      passwordVersion: true,
      encrypted: true,
    },
  });
  if (
    !post ||
    post.draft ||
    !(await resolvePostAccess(post, user, extractPostGrant(c, id), db, c.env.JWT_SECRET)).allGatesSatisfied
  )
    return c.json(missing, 404);
  await c.env.DB.prepare(
    `INSERT INTO reading_positions(user_id,post_id,percent) VALUES(?,?,?)
    ON CONFLICT(user_id,post_id) DO UPDATE SET percent=excluded.percent,updated_at=unixepoch()
    WHERE reading_positions.percent!=excluded.percent`,
  )
    .bind(user.id, id, percent)
    .run();
  return c.json({ success: true });
});

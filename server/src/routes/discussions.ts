import { Hono, type Context } from "hono";
import { eq } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { positiveId } from "../core/positive-id";
import { requireAdmin } from "../core/middleware";
import { resolvePostAccess, extractPostGrant } from "./posts";
import { albumAccess } from "./albums";
import { verifyTurnstile } from "../core/turnstile";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { commentInsert, inboxStats, moderateBatch, removeComments, replied, unanswered } from "../core/inbox";
import { digest } from "../core/oauth-config";

type App = { Bindings: Env; Variables: Variables };
type Ctx = Context<App>;
type Policy = "public" | "login_required" | "off";
type Target = { kind: "post" | "moment" | "album"; id: number; key: string; policy: Policy };
type CommentRow = { images: string; pinned: number; deleted: number; liked: number; parentDeleted: number | null };

export const discussionsRouter = new Hono<App>();
const PAGE_SIZE = 20;
const ADMIN_PAGE_SIZE = 30;
const fail = (c: Ctx, error: string, status: 400 | 401 | 403 | 404 | 409 | 415 | 503 = 400, code?: string) =>
  c.json({ success: false, error, code }, status);
const isAdmin = (c: Ctx) => ["admin", "superadmin"].includes(c.get("user")?.role ?? "");
const getPage = (c: Ctx) => Math.max(1, Math.min(100000, Math.floor(Number(c.req.query("page"))) || 1));

function commentId(c: Ctx) {
  return positiveId(c.req.param("id"));
}

async function parseBody(c: Ctx): Promise<Record<string, unknown> | null> {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

async function target(c: Ctx): Promise<Target | null> {
  const key = c.req.param("key") ?? "";
  const match = /^(post|moment|album):([1-9]\d{0,9})$/.exec(key);
  if (!match) return null;
  const kind = match[1] as Target["kind"];
  const id = Number(match[2]);
  const db = getDb(c.env.DB);
  const user = c.get("user");
  let fallback: Policy = "public";

  if (kind === "post") {
    const post = await db.query.posts.findFirst({ where: eq(schema.posts.id, id) });
    if (!post) return null;
    const access = await resolvePostAccess(post, user, extractPostGrant(c, id), db, c.env.JWT_SECRET);
    if (!access.allGatesSatisfied) return null;
    fallback = post.commentEnabled ? "public" : "off";
  } else if (kind === "album") {
    const album = await db.query.albums.findFirst({ where: eq(schema.albums.id, id) });
    if (!album || (album.draft && !isAdmin(c)) || !(await albumAccess(c, album)).isUnlocked) return null;
  } else {
    const moment = await db.query.moments.findFirst({
      where: eq(schema.moments.id, id),
      columns: { draft: true },
    });
    if (!moment || (moment.draft && !isAdmin(c))) return null;
  }

  const row = await c.env.DB.prepare("SELECT policy FROM discussion_threads WHERE key=?")
    .bind(key).first<{ policy: Policy }>();
  return { kind, id, key, policy: row?.policy ?? fallback };
}

async function actor(c: Ctx) {
  const user = c.get("user");
  if (user) return `user:${user.id}`;
  const address = c.req.header("CF-Connecting-IP") || "local";
  return `guest:${await digest(`${c.env.JWT_SECRET}:comment-like:${address}`)}`;
}

const commentFields = `c.id, c.thread_key AS target, c.parent_id AS parentId, c.content, c.images,
  c.pinned, c.deleted, c.created_at AS createdAt,
  CASE WHEN c.deleted=1 THEN '' ELSE COALESCE(NULLIF(u.nickname,''),u.username,c.guest_name) END AS name,
  CASE WHEN c.deleted=1 THEN '' ELSE COALESCE(u.avatar,'') END AS avatar,
  COALESCE(u.role,'guest') AS role,
  p.deleted AS parentDeleted, CASE WHEN p.deleted=0 THEN substr(p.content,1,110) END AS parentExcerpt,
  CASE WHEN p.deleted=1 THEN '已删除的评论' ELSE COALESCE(NULLIF(pu.nickname,''),pu.username,p.guest_name) END AS replyTo,
  (SELECT count(*) FROM discussion_likes l WHERE l.comment_id=c.id) AS likes,
  EXISTS(SELECT 1 FROM discussion_likes l WHERE l.comment_id=c.id AND l.actor=?) AS liked`;
const commentJoins = `FROM discussion_comments c LEFT JOIN users u ON u.id=c.user_id
  LEFT JOIN discussion_comments p ON p.id=c.parent_id AND p.thread_key=c.thread_key
  LEFT JOIN users pu ON pu.id=p.user_id`;

function serialize(row: CommentRow) {
  return {
    ...row,
    images: JSON.parse(row.images || "[]"),
    pinned: !!row.pinned,
    parentDeleted: !!row.parentDeleted,
    deleted: !!row.deleted,
    liked: !!row.liked,
  };
}

discussionsRouter.use("*", async (c, next) => {
  if (c.get("authBackendError")) return fail(c, "暂时无法验证登录状态，请稍后重试", 503);
  if (["POST", "PUT", "DELETE"].includes(c.req.method)) {
    if (c.req.header("Sec-Fetch-Site") === "cross-site") return fail(c, "不允许跨站提交", 403);
    const mime = c.req.header("Content-Type")?.split(";")[0].trim().toLowerCase();
    if (c.req.method !== "DELETE" && mime !== "application/json") return fail(c, "需要 JSON 请求", 415);
  }
  await next();
});

discussionsRouter.get("/moderation/summary", requireAdmin, async c => {
  const summary = await c.env.DB.prepare(inboxStats).first();
  return c.json({ success: true, summary });
});

discussionsRouter.put("/moderation/settings", requireAdmin, async c => {
  const mode = (await parseBody(c))?.mode;
  if (mode !== "direct" && mode !== "guests" && mode !== "all") return fail(c, "审核模式无效");
  await c.env.DB.prepare("INSERT INTO discussion_review(id,mode) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET mode=excluded.mode")
    .bind(mode).run();
  return c.json({ success: true, mode });
});

discussionsRouter.post("/moderation/batch", requireAdmin, async c => {
  const body = await parseBody(c);
  if (typeof body?.action !== "string" || !Array.isArray(body.ids) || !body.ids.length || body.ids.length > ADMIN_PAGE_SIZE ||
    body.ids.some(id => !Number.isSafeInteger(id) || id < 1)) return fail(c, "请选择 1 至 30 条评论");
  const ids = [...new Set<number>(body.ids)];
  const statements = moderateBatch(c.env.DB, body.action, ids);
  if (!statements) return fail(c, "无效操作");
  const [res] = await c.env.DB.batch(statements);
  return c.json({ success: true, affected: res.meta.changes, skipped: ids.length - res.meta.changes });
});

discussionsRouter.put("/moderation/mutes/:id", requireAdmin, async c => {
  const id = commentId(c);
  const days = (await parseBody(c))?.days;
  if (!id || (days !== 0 && days !== 1 && days !== 7 && days !== 30)) return fail(c, "请选择有效的评论限制期限");
  const db = c.env.DB;
  if (!days) {
    await db.prepare("DELETE FROM discussion_mutes WHERE user_id=?").bind(id).run();
  } else {
    const result = await db.prepare(`INSERT INTO discussion_mutes(user_id,until_at)
      SELECT id, unixepoch()+? FROM users WHERE id=? AND role='user'
      ON CONFLICT(user_id) DO UPDATE SET until_at=excluded.until_at`).bind(days * 86400, id).run();
    if (!result.meta.changes) return fail(c, "只能限制普通用户评论", 400);
  }
  return c.json({ success: true });
});

discussionsRouter.get("/moderation/mutes", requireAdmin, async c => {
  const page = getPage(c);
  const rows = await c.env.DB.prepare(`SELECT u.id userId, coalesce(NULLIF(u.nickname,''),u.username) name, m.until_at mutedUntil
    FROM discussion_mutes m JOIN users u ON u.id=m.user_id WHERE u.role='user' AND m.until_at>unixepoch()
    ORDER BY m.until_at DESC,u.id DESC LIMIT ? OFFSET ?`).bind(ADMIN_PAGE_SIZE+1, (page-1)*ADMIN_PAGE_SIZE).all();
  return c.json({ success: true, page, data: rows.results.slice(0, ADMIN_PAGE_SIZE), hasMore: rows.results.length>ADMIN_PAGE_SIZE });
});

discussionsRouter.get("/moderation", requireAdmin, async c => {
  const page = getPage(c);
  const view = c.req.query("view") || "all";
  const kind = c.req.query("kind") || "all";
  const search = c.req.query("q")?.trim() || "";
  if (!["all","unanswered","handled","answered","pending","published","pinned","deleted"].includes(view) ||
    !["all","post","moment","album"].includes(kind) || search.length > 100) return fail(c, "筛选条件无效");
  const queue = view === "pending";
  const where: string[] = [];
  const params: string[] = [];
  if (view === "unanswered") where.push(unanswered);
  if (view === "handled") where.push("c.deleted=0 AND h.comment_id IS NOT NULL");
  if (view === "answered") where.push("c.deleted=0 AND " + replied);
  if (view === "published") where.push("c.deleted=0");
  if (view === "pinned") where.push("c.deleted=0 AND c.pinned=1");
  if (view === "deleted") where.push("c.deleted=1");
  if (kind !== "all") { where.push("c.thread_key LIKE ?"); params.push(kind + ":%"); }
  if (search) {
    where.push(`instr(lower(c.content || char(10) || coalesce(u.nickname,'') || char(10) || coalesce(u.username,c.guest_name)
      || char(10) || coalesce(post.title,album.title,substr(moment.content,1,64),'') || char(10) || c.thread_key),lower(?))>0`);
    params.push(search);
  }
  const queueFields = `c.id,c.thread_key AS target,c.parent_id AS parentId,c.content,c.images,c.created_at AS createdAt,
    COALESCE(NULLIF(u.nickname,''),u.username,c.guest_name) AS name, COALESCE(u.role,'guest') AS role,
    COALESCE(u.avatar,'') AS avatar, p.deleted AS parentDeleted,
    CASE WHEN p.deleted=1 THEN '' ELSE COALESCE(NULLIF(pu.nickname,''),pu.username,p.guest_name) END AS replyTo,
    0 AS pinned,0 AS deleted,0 AS liked,0 AS likes,0 AS handled,0 AS answered`;
  const fields = queue ? queueFields : commentFields + ", h.comment_id IS NOT NULL AS handled, " + replied + " AS answered";
  const joins = queue ? commentJoins.replace("FROM discussion_comments c ", "FROM discussion_queue c ")
    : commentJoins + " LEFT JOIN discussion_handled h ON h.comment_id=c.id";
  if (!queue) params.unshift(await actor(c));
  const result = await c.env.DB.prepare(`SELECT ${fields}, t.policy,c.user_id AS userId,
    CASE WHEN p.deleted=0 THEN substr(p.content,1,160) ELSE NULL END AS parentText,
    COALESCE(post.title,album.title,substr(moment.content,1,64)) AS title,post.slug AS slug,
    CASE WHEN u.role='user' AND m.until_at>unixepoch() THEN m.until_at END AS mutedUntil
    ${joins}
    JOIN discussion_threads t ON t.key=c.thread_key
    LEFT JOIN posts post ON post.id=t.post_id
    LEFT JOIN albums album ON album.id=t.album_id
    LEFT JOIN moments moment ON moment.id=t.moment_id
    LEFT JOIN discussion_mutes m ON m.user_id=c.user_id
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY c.id DESC LIMIT ? OFFSET ?`)
    .bind(...params, ADMIN_PAGE_SIZE + 1, (page - 1) * ADMIN_PAGE_SIZE).all<CommentRow & {handled:number; answered:number}>();
  return c.json({
    success: true, page,
    data: result.results.slice(0, ADMIN_PAGE_SIZE).map(row => ({
      ...serialize(row), handled: !!row.handled, answered: !!row.answered, pending: queue,
    })),
    hasMore: result.results.length > ADMIN_PAGE_SIZE,
  });
});

discussionsRouter.put("/moderation/:id", requireAdmin, async c => {
  const id = commentId(c);
  if (!id) return fail(c, "评论编号无效");
  const body = await parseBody(c);
  if (typeof body?.pinned !== "boolean") return fail(c, "置顶参数无效");
  const result = await c.env.DB.prepare("UPDATE discussion_comments SET pinned=? WHERE id=? AND deleted=0")
    .bind(body.pinned ? 1 : 0, id).run();
  return result.meta.changes ? c.json({ success: true }) : fail(c, "评论不存在", 404);
});

discussionsRouter.delete("/moderation/:id", requireAdmin, async c => {
  const id = commentId(c);
  if (!id) return fail(c, "评论编号无效");
  // Keep the reply relationship while removing the text, images and identity.
  const [removed] = await c.env.DB.batch(removeComments(c.env.DB, [id]));
  return removed.meta.changes ? c.json({ success: true }) : fail(c, "评论不存在", 404);
});

discussionsRouter.get("/:key", async c => {
  const t = await target(c);
  if (!t) return fail(c, "内容不存在或尚未获得访问权限", 403);
  const page = getPage(c);
  const base = { success: true, policy: t.policy, page, authenticated: !!c.get("user") };
  if (t.policy === "off" && !isAdmin(c)) return c.json({ ...base, data: [], total: 0 });

  // Only a jump to a particular comment needs its position. Use the same
  // ordering as the list, including the ID tie-breaker for simultaneous posts.
  const focus = positiveId(c.req.query("focus"));
  const sort = c.req.query("sort");
  const popular = sort === "popular";
  const oldest = sort === "oldest";
  const precedence = popular
    ? "(c.pinned,(SELECT count(*) FROM discussion_likes WHERE comment_id=c.id),c.created_at,c.id) > (f.pinned,(SELECT count(*) FROM discussion_likes WHERE comment_id=f.id),f.created_at,f.id)"
    : oldest ? "(c.pinned,-c.created_at,-c.id) > (f.pinned,-f.created_at,-f.id)"
    : "(c.pinned,c.created_at,c.id) > (f.pinned,f.created_at,f.id)";
  const order = popular ? "likes DESC,c.created_at DESC,c.id DESC" :
    oldest ? "c.created_at ASC,c.id ASC" : "c.created_at DESC,c.id DESC";
  const summary = focus
    ? c.env.DB.prepare(`SELECT count(*) AS n,
        sum(CASE WHEN f.id IS NULL THEN NULL ELSE ${precedence} END) AS ahead
        FROM discussion_comments c
        LEFT JOIN discussion_comments f ON f.thread_key=c.thread_key AND f.id=?
        WHERE c.thread_key=?`).bind(focus, t.key)
    : c.env.DB.prepare("SELECT count(*) AS n FROM discussion_comments WHERE thread_key=?").bind(t.key);
  const count = await summary.first<{ n: number; ahead?: number | null }>();
  const total = count?.n ?? 0;
  if (!total) return c.json({ ...base, data: [], total });
  if (count?.ahead != null) base.page = Math.floor(count.ahead / PAGE_SIZE) + 1;
  const result = await c.env.DB.prepare(`SELECT ${commentFields} ${commentJoins} WHERE c.thread_key=?
    ORDER BY c.pinned DESC,${order} LIMIT ? OFFSET ?`)
    .bind(await actor(c), t.key, PAGE_SIZE, (base.page - 1) * PAGE_SIZE).all<CommentRow>();
  return c.json({ ...base, data: result.results.map(serialize), total });
});

discussionsRouter.get("/:key/policy", requireAdmin, async c => {
  const t = await target(c);
  return t ? c.json({ success: true, policy: t.policy }) : fail(c, "内容不存在", 404);
});

discussionsRouter.put("/:key/policy", requireAdmin, async c => {
  const t = await target(c);
  if (!t) return fail(c, "内容不存在", 404);
  const body = await parseBody(c);
  const policy = body?.policy;
  if (policy !== "off" && policy !== "public" && policy !== "login_required") return fail(c, "评论策略无效");
  // The column name is restricted to the closed target parser.
  const save = c.env.DB.prepare(`INSERT INTO discussion_threads(key,policy,${t.kind}_id) VALUES (?,?,?)
    ON CONFLICT(key) DO UPDATE SET policy=excluded.policy`).bind(t.key, policy, t.id);
  if (t.kind === "post") {
    await c.env.DB.batch([
      save,
      c.env.DB.prepare("UPDATE posts SET comment_enabled=? WHERE id=?").bind(policy === "off" ? 0 : 1, t.id),
    ]);
  } else {
    await save.run();
  }
  return c.json({ success: true, policy });
});

function imageUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048 || /[\s\\]/.test(value)) return null;
  try {
    if (value.startsWith("/api/blob/")) {
      const url = new URL(value, "https://media.invalid");
      if (!url.pathname.startsWith("/api/blob/") || url.pathname.length <= "/api/blob/".length) return null;
      const key = decodeURIComponent(url.pathname.slice("/api/blob/".length));
      if (key.split("/").some(part => part === "." || part === "..")) return null;
      return url.pathname;
    }
    // External images load directly in the browser. Never make arbitrary requests from the Worker.
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname) ||
        /^\d+(?:\.\d+)+$/.test(url.hostname) ||
        /(?:^|\.)(localhost|local|internal|lan|home)$/.test(url.hostname)) return null;
    return url.href.length <= 2048 ? url.href : null;
  } catch {
    return null;
  }
}

discussionsRouter.post("/:key", authAttemptBudget(6, 60, "discussion-write"), async c => {
  const t = await target(c);
  if (!t) return fail(c, "内容不存在或尚未获得访问权限", 403);
  if (t.policy === "off") return fail(c, "评论已关闭", 403, "DISCUSSION_CLOSED");
  const user = c.get("user");
  if (t.policy === "login_required" && !user) return fail(c, "请先登录后评论", 401);
  const body = await parseBody(c);
  if (!body) return fail(c, "评论格式无效");
  const content = typeof body.content === "string" ? body.content.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!user && (!name || name.length > 40)) return fail(c, "请填写昵称，最多 40 字");
  if (content.length > 2000) return fail(c, "评论最多 2000 字");
  const { images: submittedImages = [] } = body;
  if (!Array.isArray(submittedImages) || submittedImages.length > 3) return fail(c, "最多添加 3 张图片");
  const images = submittedImages.map(imageUrl);
  if (images.includes(null)) return fail(c, "请使用有效的公网 HTTPS 图片地址或站内媒体地址", 400, "INVALID_IMAGE");
  if (!content && !images.length) return fail(c, "评论不能为空");

  const parentId = body.parentId ?? null;
  if (parentId !== null) {
    if (typeof parentId !== "number" || !Number.isSafeInteger(parentId) || parentId < 1) return fail(c, "回复目标无效");
    const parent = await c.env.DB.prepare("SELECT id FROM discussion_comments WHERE id=? AND thread_key=? AND deleted=0")
      .bind(parentId, t.key).first();
    if (!parent) return fail(c, "回复目标不存在或已删除", 400, "DISCUSSION_CHANGED");
  }
  if (user && !isAdmin(c)) {
    const muted = await c.env.DB.prepare("SELECT 1 FROM discussion_mutes WHERE user_id=? AND until_at>unixepoch()").bind(user.id).first();
    if (muted) return fail(c, "当前账号暂时无法评论", 403, "DISCUSSION_MUTED");
  }
  const verification = await verifyTurnstile(c, typeof body.turnstileToken === "string" ? body.turnstileToken : undefined);
  if (!verification.success) return fail(c, verification.message || "请完成人机验证", 403, "VERIFICATION_REQUIRED");

  // Turnstile can take several seconds. Recheck the policy and parent in the write itself.
  const [, inserted, queued] = await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO discussion_threads(key,policy,${t.kind}_id) VALUES (?,?,?)
      ON CONFLICT(key) DO NOTHING`).bind(t.key, t.policy, t.id),
    commentInsert(c.env.DB, t.key, user, name, parentId, content, JSON.stringify(images), false),
    commentInsert(c.env.DB, t.key, user, name, parentId, content, JSON.stringify(images), true),
  ]);
  if (queued.meta.changes) return c.json({ success: true, pending: true }, 202);
  if (!inserted.meta.changes) return fail(c, "评论设置或回复目标已改变，请刷新重试", 409, "DISCUSSION_CHANGED");
  return c.json({ success: true, id: inserted.meta.last_row_id }, 201);
});

discussionsRouter.put("/:key/likes/:id", authAttemptBudget(60, 60, "discussion-like"), async c => {
  const t = await target(c);
  if (!t || t.policy === "off") return fail(c, "评论不可用", 403);
  const user = c.get("user");
  if (t.policy === "login_required" && !user) return fail(c, "请先登录", 401);
  const id = commentId(c);
  if (!id) return fail(c, "评论编号无效");
  const body = await parseBody(c);
  if (typeof body?.liked !== "boolean") return fail(c, "点赞参数无效");

  // Guard the write against concurrent moderation. Return the actual state, including duplicate clicks.
  const who = await actor(c);
  const active = `SELECT c.id FROM discussion_comments c JOIN discussion_threads t ON t.key=c.thread_key
    WHERE c.id=? AND c.thread_key=? AND c.deleted=0 AND (t.policy='public' OR (t.policy='login_required' AND ?=1))`;
  const mutation = body.liked
    ? `INSERT INTO discussion_likes(comment_id,actor) SELECT ?,? WHERE EXISTS (${active}) ON CONFLICT DO NOTHING`
    : `DELETE FROM discussion_likes WHERE comment_id=? AND actor=? AND EXISTS (${active})`;
  await c.env.DB.prepare(mutation).bind(id, who, id, t.key, user ? 1 : 0).run();
  const counts = await c.env.DB.prepare(`SELECT
      (SELECT count(*) FROM discussion_likes WHERE comment_id=?) AS likes,
      EXISTS(SELECT 1 FROM discussion_likes WHERE comment_id=? AND actor=?) AS liked
    WHERE EXISTS (${active})`)
    .bind(id, id, who, id, t.key, user ? 1 : 0).first<{ likes: number; liked: number }>();
  if (!counts) return fail(c, "评论不存在或已关闭", 404, "DISCUSSION_CHANGED");
  return c.json({ success: true, likes: counts.likes, liked: !!counts.liked });
});

import { Hono, type Context } from "hono";
import { live, liveThreadFor } from "../core/content-lifecycle";
import { and, eq, sql } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { positiveId } from "../core/positive-id";
import { matchReader, requireAdmin, requireAuth, requireEditor, requireReader } from "../core/middleware";
import { resolvePostAccess, extractPostGrant, albumAccess } from "../core/content-access";
import { verifyTurnstile } from "../core/turnstile";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { reviewNewComment } from "../core/workbench";
import { inBackground } from "../core/background";
import { notifyReplies, notifyStaff } from "../core/notifications";
import { commentInsert, inboxStats, moderateBatch, removeComments, replied } from "../core/inbox";
import { canManage } from "../../../shared/workspace-access";
import { adviceJoin, reviewCounts } from "../core/queue-review";
import { inboxBadge, inboxFilter, inboxGroups, inboxKinds, inboxViews, isUnread, markInboxRead, readJoins, threadCounts, threadKey } from "../core/inbox-groups";
import { countingEnabled, countRead } from "../core/content-performance";
import { momentSummary } from "../../../shared/content-summary";
import { actor, interaction, interactionFields, lookupInteraction } from "../core/interaction";

type App = { Bindings: Env; Variables: Variables };
type Ctx = Context<App>;
type Policy = "public" | "login_required" | "off";
type Target = { kind: "post" | "moment" | "album"; id: number; key: string; policy: Policy; title: string; slug?: string | null };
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

async function target(c: Ctx, key = c.req.param("key") ?? ""): Promise<Target | null> {
  const match = /^(post|moment|album):([1-9]\d{0,9})$/.exec(key);
  if (!match) return null;
  const kind = match[1] as Target["kind"];
  const id = Number(match[2]);
  const db = getDb(c.env.DB);
  const user = c.get("user");
  let fallback: Policy = "public";
  let title = "";
  let slug: string | null | undefined;

  if (kind === "post") {
    const post = await db.query.posts.findFirst({ where: and(eq(schema.posts.id, id),live("post",schema.posts.id)), columns: {
      id: true, title: true, slug: true, uid: true, permissionType: true, draft: true, encrypted: true,
      password: true, passwordVersion: true, commentEnabled: true,
    } });
    if (!post) return null;
    const access = await resolvePostAccess(post, user, extractPostGrant(c, id), db, c.env.JWT_SECRET);
    if (!access.allGatesSatisfied) return null;
    title = post.title;
    slug = post.slug;
    fallback = post.commentEnabled ? "public" : "off";
  } else if (kind === "album") {
    const album = await db.query.albums.findFirst({ where: and(eq(schema.albums.id, id),live("album",schema.albums.id)) });
    if (!album || (album.draft && !isAdmin(c)) || !(await albumAccess(c, album)).isUnlocked) return null;
    title = album.title;
    slug = album.slug;
  } else {
    const moment = await db.query.moments.findFirst({
      where: and(eq(schema.moments.id, id),live("moment",schema.moments.id)),
      columns: { draft: true },
      extras: { excerpt: sql<string>`substr(${schema.moments.content},1,96)`.as("excerpt") },
    });
    if (!moment || (moment.draft && !isAdmin(c))) return null;
    title = momentSummary(moment.excerpt);
  }

  const row = await c.env.DB.prepare("SELECT policy FROM discussion_threads WHERE key=?")
    .bind(key).first<{ policy: Policy }>();
  return { kind, id, key, title, slug, policy: fallback === "off" ? "off" : row?.policy ?? fallback };
}

const commentFields = `c.id, c.thread_key AS target, c.parent_id AS parentId, c.content, c.images,
  c.pinned, c.deleted, c.created_at AS createdAt,
  CASE WHEN c.deleted=1 THEN '' ELSE COALESCE(NULLIF(u.nickname,''),u.username,c.guest_name) END AS name,
  CASE WHEN c.deleted=1 THEN '' ELSE COALESCE(u.avatar,'') END AS avatar,
  COALESCE(u.role,'guest') AS role,
  p.deleted AS parentDeleted, CASE WHEN p.deleted=0 THEN substr(p.content,1,110) END AS parentExcerpt,
  CASE WHEN p.deleted=1 THEN '已删除的评论' ELSE COALESCE(NULLIF(pu.nickname,''),pu.username,p.guest_name) END AS replyTo,
  CASE WHEN c.deleted=1 THEN 0 ELSE (SELECT count(*) FROM discussion_likes l WHERE l.comment_id=c.id) END AS likes,
  (c.deleted=0 AND EXISTS(SELECT 1 FROM discussion_likes l WHERE l.comment_id=c.id AND l.actor=?)) AS liked`;
const commentJoins = `FROM discussion_comments c LEFT JOIN users u ON u.id=c.user_id
  LEFT JOIN discussion_comments p ON p.id=c.parent_id AND p.thread_key=c.thread_key
  LEFT JOIN users pu ON pu.id=p.user_id`;

function commentImages(stored: string): string[] {
  try {
    const values: unknown = JSON.parse(stored || "[]");
    return Array.isArray(values)
      ? values.slice(0, 3).map(imageUrl).filter((src): src is string => !!src)
      : [];
  } catch {
    return [];
  }
}

function serialize(row: CommentRow) {
  return {
    ...row,
    images: commentImages(row.images),
    pinned: !!row.pinned,
    parentDeleted: !!row.parentDeleted,
    deleted: !!row.deleted,
    liked: !!row.liked,
  };
}

discussionsRouter.use("*", async (c, next) => {
  if (c.req.path.includes("/moderation")) c.header("Cache-Control","private, no-store");
  if (c.get("authBackendError")) return fail(c, "暂时无法验证登录状态，请稍后重试", 503);
  if (["POST", "PUT", "DELETE"].includes(c.req.method)) {
    if (c.req.header("Sec-Fetch-Site") === "cross-site") return fail(c, "不允许跨站提交", 403);
    const mime = c.req.header("Content-Type")?.split(";")[0].trim().toLowerCase();
    if (c.req.method !== "DELETE" && mime !== "application/json") return fail(c, "需要 JSON 请求", 415);
  }
  await next();
});

const replyClause = "p.user_id=? AND p.deleted=0 AND (c.user_id IS NULL OR c.user_id!=?)";
const unreadClause = "NOT EXISTS(SELECT 1 FROM discussion_reads r WHERE r.user_id=p.user_id AND r.comment_id=c.id)";

// A read receipt is accepted only after resolving access to the current source.
// It reveals neither the author nor whether the supplied comment belongs to them.
discussionsRouter.put("/activity/read", requireAuth, async c => {
  const body = await parseBody(c);
  const user = c.get("user")!;
  const id = body?.id;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || typeof body?.target !== "string")
    return fail(c, "回复编号无效");
  const source = await target(c, body.target);
  if (!source || source.policy === "off") return fail(c, "内容不可用", 403);
  await c.env.DB.prepare(`INSERT OR IGNORE INTO discussion_reads(user_id,comment_id)
    SELECT p.user_id,c.id FROM discussion_comments c JOIN discussion_comments p ON p.id=c.parent_id AND p.thread_key=c.thread_key
    JOIN discussion_threads t ON t.key=c.thread_key
    WHERE c.id=? AND c.thread_key=? AND c.deleted=0 AND t.policy!='off' AND ${replyClause}`)
    .bind(id, source.key, user.id, user.id).run();
  return c.json({ success: true });
});

// Filter by the viewer's actual parent comment, not by a nickname or reply text.
// Only one page of candidates is read at a time, with access rechecked once per
// distinct source (a purchase or password grant may have expired since posting).
discussionsRouter.get("/activity", requireAuth, async c => {
  const user = c.get("user")!;
  const mode = c.req.query("view") || "mine";
  const before = c.req.query("before");
  if (!["mine", "replies", "unread"].includes(mode) || (before && !positiveId(before))) return fail(c, "筛选条件无效");
  const limit = 10;
  const replies = mode !== "mine";
  const clause = replies ? replyClause + (mode === "unread" ? " AND " + unreadClause : "") : "c.user_id=?";
  const badge = mode === "unread" && c.req.query("badge") === "1";
  const args = replies ? [user.id, user.id] : [user.id];
  if (before) args.push(Number(before));
  const rows = await c.env.DB.prepare(`SELECT c.id,c.thread_key AS target, ${badge ? "1 AS unread" : `c.created_at AS createdAt, ${replies ? unreadClause : 0} AS unread,
    substr(c.content,1,180) AS content, COALESCE(NULLIF(u.nickname,''),u.username,c.guest_name) AS name,
    CASE WHEN p.deleted=0 THEN COALESCE(NULLIF(pu.nickname,''),pu.username,p.guest_name) END AS replyTo,
    (SELECT count(*) FROM discussion_likes l WHERE l.comment_id=c.id) AS likes`}
    ${commentJoins}
    JOIN discussion_threads t ON t.key=c.thread_key
    WHERE ${clause} AND c.deleted=0 AND t.policy!='off' ${before ? "AND c.id<?" : ""}
    ORDER BY c.id DESC LIMIT ?`).bind(...args, limit + 1).all<{ id: number; target: string; unread: number }>();
  const candidates = rows.results.slice(0, limit);
  const keys = [...new Set(candidates.map(row => row.target))];
  const sources = new Map(await Promise.all(keys.map(async key => [key, await target(c, key)] as const)));
  const data = candidates.flatMap(row => {
    const source = sources.get(row.target);
    return !source || source.policy === "off" ? [] : [{ ...row, unread: !!row.unread, title: source.title, slug: source.slug }];
  });
  const cursor = rows.results.length > limit ? candidates.at(-1)?.id : null;
  if (badge) return c.json({ success: true, unread: data.length > 0, cursor: data.length ? null : cursor });
  return c.json({ success: true, data, cursor });
});

discussionsRouter.get("/moderation/summary", requireReader, async c => {
  const db=c.env.DB, userId=c.get("user")!.id, target=c.req.query("target") || "";
  if (target && !threadKey.test(target)) return fail(c,"内容编号无效");
  const queries=[db.prepare(inboxStats),inboxBadge(db,userId)];
  if (target) queries.push(threadCounts(db,userId,target));
  const manager=canManage(c.get("user"));
  if (manager) queries.push(reviewCounts(db,target));
  const results=await db.batch(queries);
  return c.json({success:true,summary:results[0].results[0],badge:results[1].results[0],
    thread:target ? results[2].results[0] : undefined,
    review:manager ? results[results.length-1].results[0] : undefined});
});

discussionsRouter.get("/moderation/badge",requireReader,async c=>{
  return c.json({success:true,data:await inboxBadge(c.env.DB,c.get("user")!.id).first()});
});

discussionsRouter.put("/moderation/read",requireReader,async c=>{
  const body=await parseBody(c);
  const scope=body?.scope, published=body?.published, pending=body?.pending;
  if (typeof scope!=="string" || (scope!=="*" && !threadKey.test(scope)) ||
      typeof published!=="number" || typeof pending!=="number" ||
      !Number.isSafeInteger(published) || !Number.isSafeInteger(pending) || published<0 || pending<0) {
    return fail(c,"已读位置无效");
  }
  const userId=c.get("user")!.id;
  const [marked,counts]=await c.env.DB.batch([
    markInboxRead(c.env.DB,userId,scope,published,pending),inboxBadge(c.env.DB,userId),
  ]);
  if (!marked.meta.changes) return fail(c,"评论来源不存在",404);
  return c.json({success:true,data:counts.results[0]});
});

discussionsRouter.get("/moderation/groups",requireReader,async c=>{
  const view=c.req.query("view") || "sources", kind=c.req.query("kind") || "all", search=c.req.query("q")?.trim() || "";
  if (![...inboxViews,"sources","unread"].includes(view) || !inboxKinds.includes(kind) || search.length>100)
    return fail(c,"筛选条件无效");
  const user=c.get("user")!;
  const focus=c.req.query("focus") || "";
  if (focus && (focus!=="flagged" || view!=="pending")) return fail(c,"筛选条件无效");
  if (focus==="flagged" && !canManage(user)) return fail(c,"需要管理权限",403);
  const page=await inboxGroups(c.env.DB,user.id,view,kind,search,getPage(c),canManage(user),focus);
  return c.json({success:true,...page});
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
  if (body.action === "approve" && res.meta.changes)
    await inBackground(c, notifyReplies(c.env, res.meta.last_row_id, res.meta.changes));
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

discussionsRouter.get("/moderation", requireReader, async c => {
  let page = getPage(c);
  const view = c.req.query("view") || "all";
  const kind = c.req.query("kind") || "all";
  const search = c.req.query("q")?.trim() || "";
  const thread = c.req.query("target") || "";
  if (thread && !threadKey.test(thread)) return fail(c, "内容编号无效");
  if (!inboxViews.includes(view) || !inboxKinds.includes(kind) || search.length > 100) return fail(c, "筛选条件无效");
  const queue = view === "pending";
  const focus=c.req.query("focus") || "";
  const showAdvice = queue && canManage(c.get("user"));
  if (focus==="flagged" && !canManage(c.get("user"))) return fail(c,"需要管理权限",403);
  if (focus && !(focus==="flagged" && queue) && !(focus==="unread" && thread && (queue || view==="published")))
    return fail(c,"筛选条件无效");
  const locate=c.req.query("locate");
  if (locate!==undefined) {
    const id=positiveId(locate);
    if (!id || !thread || view!=="published" || kind!=="all" || focus || search) return fail(c,"无效的评论定位");
    const position=await c.env.DB.prepare(`SELECT (SELECT count(*) FROM discussion_comments n
      WHERE n.thread_key=c.thread_key AND n.deleted=0 AND n.id>c.id) ahead
      FROM discussion_comments c WHERE c.id=? AND c.thread_key=? AND c.deleted=0 AND ${liveThreadFor()}`)
      .bind(id,thread).first<{ahead:number}>();
    if (!position) return fail(c,"评论已删除或不属于这条内容",404,"DISCUSSION_CHANGED");
    page=Math.floor(position.ahead/ADMIN_PAGE_SIZE)+1;
  }
  const {where,params}=inboxFilter(view,kind,search,thread,focus);
  const queueFields = `c.id,c.thread_key AS target,c.parent_id AS parentId,c.content,c.images,c.created_at AS createdAt,
    COALESCE(NULLIF(u.nickname,''),u.username,c.guest_name) AS name, COALESCE(u.role,'guest') AS role,
    COALESCE(u.avatar,'') AS avatar, p.deleted AS parentDeleted,
    CASE WHEN p.deleted=1 THEN '' ELSE COALESCE(NULLIF(pu.nickname,''),pu.username,p.guest_name) END AS replyTo,
    0 AS pinned,0 AS deleted,0 AS liked,0 AS likes,0 AS handled,0 AS answered
    ${showAdvice ? ", suggestion.reason AS aiReason,suggestion.confidence AS aiConfidence,suggestion.action AS aiAction" : ""}`;
  const fields = queue ? queueFields : commentFields + ", h.comment_id IS NOT NULL AS handled, " + replied + " AS answered";
  const joins = queue ? commentJoins.replace("FROM discussion_comments c ", "FROM discussion_queue c ")
    : commentJoins + " LEFT JOIN discussion_handled h ON h.comment_id=c.id";
  params.unshift(c.get("user")!.id);
  if (!queue) params.unshift(await actor(c));
  const result = await c.env.DB.prepare(`SELECT ${fields}, t.policy,c.user_id AS userId, ${isUnread(queue)} AS unread,
    CASE WHEN p.deleted=0 THEN substr(p.content,1,160) ELSE NULL END AS parentText,
    COALESCE(post.title,album.title,substr(moment.content,1,96)) AS title,post.slug AS slug,
    CASE WHEN u.role='user' AND m.until_at>unixepoch() THEN m.until_at END AS mutedUntil
    ${joins}
    JOIN discussion_threads t ON t.key=c.thread_key
    LEFT JOIN posts post ON post.id=t.post_id
    LEFT JOIN albums album ON album.id=t.album_id
    LEFT JOIN moments moment ON moment.id=t.moment_id
    LEFT JOIN discussion_mutes m ON m.user_id=c.user_id
    ${readJoins(queue)}
    ${showAdvice ? adviceJoin : ""}
    ${where}
    ORDER BY c.id DESC LIMIT ? OFFSET ?`)
    .bind(...params, ADMIN_PAGE_SIZE + 1, (page - 1) * ADMIN_PAGE_SIZE).all<CommentRow & {unread:number; handled:number; answered:number; target:string; title:string | null}>();
  return c.json({
    success: true, page,
    data: result.results.slice(0, ADMIN_PAGE_SIZE).map(row => ({
      ...serialize(row), unread: !!row.unread, handled: !!row.handled, answered: !!row.answered, pending: queue,
      title: row.target.startsWith("moment:") ? momentSummary(row.title ?? "") : row.title,
    })),
    hasMore: result.results.length > ADMIN_PAGE_SIZE,
  });
});

discussionsRouter.put("/moderation/:id", requireAdmin, async c => {
  const id = commentId(c);
  if (!id) return fail(c, "评论编号无效");
  const body = await parseBody(c);
  if (typeof body?.pinned !== "boolean") return fail(c, "置顶参数无效");
  const result = await c.env.DB.prepare(`UPDATE discussion_comments SET pinned=? WHERE id=? AND deleted=0 AND ${liveThreadFor("thread_key")}`)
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

// A conversation is loaded only on demand. Follow the selected comment to
// its root and include its descendants, even across pages. UNION terminates
// cycles in imported data. Every traversal remains in the authorized source.
const conversationQuery = `WITH RECURSIVE
  ancestors(id, parent_id) AS (
    SELECT id,parent_id FROM discussion_comments WHERE thread_key=? AND id=?
    UNION
    SELECT c.id,c.parent_id FROM discussion_comments c JOIN ancestors a ON c.id=a.parent_id
      WHERE c.thread_key=?
  ),
  conversation(id) AS (
    SELECT id FROM ancestors WHERE parent_id IS NULL
    UNION
    SELECT c.id FROM discussion_comments c JOIN conversation p ON p.id=c.parent_id
      WHERE c.thread_key=?
  )`;

discussionsRouter.get("/:key", async c => {
  const t = await target(c);
  if (!t) return fail(c, "内容不存在或尚未获得访问权限", 403);
  const page = getPage(c);
  const user = c.get("user");
  const base = { success: true, policy: t.policy, page, authenticated: !!user, title: t.title, slug: t.slug };
  if (c.req.query("view") === "summary") {
    const row = t.policy === "off" ? null : await lookupInteraction(c, t.key, await actor(c));
    return c.json({ ...base, interaction: interaction(row, !!user, t.policy) },
      200, { "Cache-Control": "private, no-store" });
  }
  if (t.policy === "off" && !isAdmin(c)) return c.json({ ...base, data: [], total: 0 });

  // Only a jump to a particular comment needs its position. Use the same
  // ordering as the list, including the ID tie-breaker for simultaneous posts.
  const focus = positiveId(c.req.query("focus"));
  const selected = c.req.query("conversation");
  const conversation = positiveId(selected);
  if (selected !== undefined && !conversation) return fail(c, "对话编号无效");
  const prefix = conversation ? conversationQuery : "";
  const scope = "c.thread_key=?" + (conversation ? " AND c.id IN (SELECT id FROM conversation)" : "");
  const params = conversation ? [t.key, conversation, t.key, t.key] : [];
  const sort = c.req.query("sort");
  const popular = sort === "popular";
  const oldest = sort === "oldest";
  const precedence = conversation ? "(c.created_at,c.id) < (f.created_at,f.id)" : popular
    ? "(c.pinned,(SELECT count(*) FROM discussion_likes WHERE comment_id=c.id),c.created_at,c.id) > (f.pinned,(SELECT count(*) FROM discussion_likes WHERE comment_id=f.id),f.created_at,f.id)"
    : oldest ? "(c.pinned,-c.created_at,-c.id) > (f.pinned,-f.created_at,-f.id)"
    : "(c.pinned,c.created_at,c.id) > (f.pinned,f.created_at,f.id)";
  const order = conversation ? "c.created_at ASC,c.id ASC" :
    "c.pinned DESC," + (popular ? "likes DESC,c.created_at DESC,c.id DESC" :
      oldest ? "c.created_at ASC,c.id ASC" : "c.created_at DESC,c.id DESC");
  const summary = focus
    ? c.env.DB.prepare(`${prefix} SELECT count(*) AS n,
        sum(CASE WHEN f.id IS NULL THEN NULL ELSE ${precedence} END) AS ahead
        FROM discussion_comments c
        LEFT JOIN discussion_comments f ON f.thread_key=c.thread_key AND f.id=?
        WHERE ${scope}`).bind(...params, focus, t.key)
    : c.env.DB.prepare(`${prefix} SELECT count(*) AS n FROM discussion_comments c WHERE ${scope}`)
      .bind(...params, t.key);
  const who = await actor(c);
  const [count, row] = await Promise.all([
    summary.first<{ n: number; ahead?: number | null }>(),
    lookupInteraction(c, t.key, who),
  ]);
  const summaryState = interaction(row, !!user, t.policy);
  const total = count?.n ?? 0;
  if (conversation && !total) return fail(c, "找不到这段对话", 404, "DISCUSSION_CHANGED");
  if (!total) return c.json({ ...base, interaction: summaryState, data: [], total });
  if (count?.ahead != null) base.page = Math.floor(count.ahead / PAGE_SIZE) + 1;
  base.page = Math.min(base.page, Math.ceil(total / PAGE_SIZE));
  // Only a manager needs private moderation state. Avoid all extra lookups for readers.
  const manage=canManage(user);
  const controls=manage ? `,CASE WHEN c.deleted=0 AND u.role='user' THEN c.user_id END AS memberId,
    EXISTS(SELECT 1 FROM discussion_handled h WHERE h.comment_id=c.id) AS handled,
    ${replied} AS answered,
    (SELECT count(*) FROM discussion_comments r WHERE r.parent_id=c.id AND r.thread_key=c.thread_key AND r.deleted=0) replyCount,
    (SELECT until_at FROM discussion_mutes WHERE user_id=c.user_id AND until_at>unixepoch()) mutedUntil` : "";
  const result = await c.env.DB.prepare(`${prefix} SELECT ${commentFields}${controls}, c.user_id=? AS mine, p.user_id=? AS parentMine,
    EXISTS(SELECT 1 FROM discussion_comments r WHERE r.parent_id=c.id AND r.thread_key=c.thread_key) AS hasReplies
    ${commentJoins} WHERE ${scope}
    ORDER BY ${order} LIMIT ? OFFSET ?`)
    .bind(...params, who, user?.id ?? null, user?.id ?? null, t.key, PAGE_SIZE, (base.page - 1) * PAGE_SIZE)
    .all<CommentRow & { mine: number; parentMine: number; hasReplies: number }>();
  return c.json({ ...base, interaction: summaryState, data: result.results.map(row => ({
    ...serialize(row), mine: !!row.mine, parentMine: !!row.parentMine, hasReplies: !!row.hasReplies,
  })), total },200,{"Cache-Control":"private, no-store"});
});

discussionsRouter.get("/:key/policy", requireReader, matchReader, async c => {
  const t = await target(c);
  return t ? c.json({ success: true, policy: t.policy }) : fail(c, "内容不存在", 404);
});

discussionsRouter.put("/:key/policy", requireEditor, matchReader, async c => {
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

// Only a staff reply to an existing comment can use this authenticated
// endpoint. A body flag, a role label, or a normal public post never opts out.
discussionsRouter.post("/moderation/reply/:key", requireEditor, authAttemptBudget(30,60,"inbox-reply"), c => writeComment(c,true));
discussionsRouter.post("/:key/read", async (c, next) => {
  if (isAdmin(c) || c.req.header("DNT") === "1" || c.req.header("Sec-GPC") === "1"
    || !await countingEnabled(c.env.DB)) return c.json({ success: true });
  await next();
}, authAttemptBudget(60,60,"content-read"), async c => {
  const item = await target(c);
  // Always acknowledge in the same way. Never reveal whether the target exists or is gated.
  if (item) await countRead(c.env.DB,item.key);
  return c.json({ success: true });
});
discussionsRouter.post("/:key", authAttemptBudget(6, 60, "discussion-write"), c => writeComment(c,false));
async function writeComment(c:Ctx, staffReply:boolean) {
  const t = await target(c);
  if (!t) return fail(c, "内容不存在或尚未获得访问权限", 403);
  if (t.policy === "off") return fail(c, "评论已关闭", 403, "DISCUSSION_CLOSED");
  const user = c.get("user");
  if (user?.workspaceAccess === "read") return fail(c, "只读账号不能代表站点回复", 403, "WORKSPACE_FORBIDDEN");
  const body = await parseBody(c);
  if (!body) return fail(c, "评论格式无效");
  // The caller can opt into a consistency check, never select an author.
  if ("expectedAuthor" in body && body.expectedAuthor !== (user?.id ?? null)) {
    return fail(c, "登录状态已改变，请重新登录后再发送", 409, "DISCUSSION_ACCOUNT_CHANGED");
  }
  if (t.policy === "login_required" && !user) return fail(c, "请先登录后评论", 401);
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (content.length > 2000) return fail(c, "评论最多 2000 字");
  const { images: submittedImages = [] } = body;
  if (!Array.isArray(submittedImages) || submittedImages.length > 3) return fail(c, "最多添加 3 张图片");
  const images = submittedImages.map(imageUrl);
  if (images.includes(null)) return fail(c, "请使用有效的公网 HTTPS 图片地址或站内媒体地址", 400, "INVALID_IMAGE");
  if (!content && !images.length) return fail(c, "评论不能为空");

  const parentId = body.parentId ?? null;
  if (staffReply && (!user || body.expectedAuthor !== user.id || parentId === null || !content || images.length))
    return fail(c,"请确认后台账号和回复目标",400,"DISCUSSION_CHANGED");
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
  if (!staffReply) {
    const verification = await verifyTurnstile(c, typeof body.turnstileToken === "string" ? body.turnstileToken : undefined, "comment");
    if (!verification.success) return fail(c, verification.message || "请完成人机验证", 403, "VERIFICATION_REQUIRED");
  }

  // Turnstile can take several seconds. Recheck the policy and parent in the write itself.
  const [, inserted, queued] = await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO discussion_threads(key,policy,${t.kind}_id) VALUES (?,?,?)
      ON CONFLICT(key) DO NOTHING`).bind(t.key, t.policy, t.id),
    commentInsert(c.env.DB, t.key, user, parentId, content, JSON.stringify(images), false),
    commentInsert(c.env.DB, t.key, user, parentId, content, JSON.stringify(images), true),
  ]);
  if (queued.meta.changes) {
    const id = queued.meta.last_row_id;
    await inBackground(c, (async () => {
      if (!isAdmin(c) && content) await reviewNewComment(c.env, "queue", id);
      await notifyStaff(c.env, "comments", id);
    })());
    return c.json({ success: true, pending: true }, 202);
  }
  if (!inserted.meta.changes) return fail(c, "评论设置或回复目标已改变，请刷新重试", 409, "DISCUSSION_CHANGED");
  const id = inserted.meta.last_row_id;
  const review = !isAdmin(c) && !!content;
  if (review || parentId) await inBackground(c, (async () => {
    if (review) await reviewNewComment(c.env, "comment", id);
    if (parentId) await notifyReplies(c.env, id);
  })());
  return c.json({ success: true, id: inserted.meta.last_row_id }, 201);
}

// Content reactions are separate from likes on individual responses.
discussionsRouter.put("/:key/reaction", authAttemptBudget(60, 60, "discussion-reaction"), async c => {
  const t = await target(c);
  if (!t || t.policy === "off") return fail(c, "互动不可用", 403, "DISCUSSION_CLOSED");
  const user = c.get("user");
  if (user?.workspaceAccess === "read") return fail(c, "只读账号不能点赞", 403, "WORKSPACE_FORBIDDEN");
  if (!user && t.policy === "login_required") return fail(c, "请先登录", 401, "LOGIN_REQUIRED");
  const body = await parseBody(c);
  if (typeof body?.liked !== "boolean") return fail(c, "点赞参数无效");
  const who = await actor(c);
  const allowed = `SELECT 1 FROM discussion_threads WHERE key=?
    AND (policy='public' OR (policy='login_required' AND ?=1))`;
  const mutation = body.liked
    ? `INSERT INTO discussion_reactions(thread_key,actor) SELECT ?,? WHERE EXISTS (${allowed}) ON CONFLICT DO NOTHING`
    : `DELETE FROM discussion_reactions WHERE thread_key=? AND actor=? AND EXISTS (${allowed})`;
  const db = c.env.DB;
  const [, , state] = await db.batch<{ likes: number; liked: number; comments: number }>([
    db.prepare(`INSERT INTO discussion_threads(key,policy,${t.kind}_id) VALUES (?,?,?) ON CONFLICT(key) DO NOTHING`)
      .bind(t.key, t.policy, t.id),
    db.prepare(mutation).bind(t.key, who, t.key, user ? 1 : 0),
    db.prepare(`SELECT ${interactionFields} FROM discussion_threads t WHERE t.key=? AND EXISTS (${allowed})`)
      .bind(who, t.key, t.key, user ? 1 : 0),
  ]);
  const row = state.results[0];
  if (!row) return fail(c, "评论设置已变更，请刷新重试", 409, "DISCUSSION_CHANGED");
  return c.json({ success: true, likes: row.likes, liked: !!row.liked, comments: row.comments });
});

// Only a verified user ID can establish ownership. Guest names and IPs cannot.
discussionsRouter.delete("/:key/comments/:id", requireAuth, async c => {
  const id = commentId(c);
  const t = await target(c);
  const user = c.get("user")!;
  if (user.workspaceAccess === "read") return fail(c, "只读账号不能删除评论", 403, "WORKSPACE_FORBIDDEN");
  if (!t || t.policy === "off") return fail(c, "评论不可用", 403);
  if (!id) return fail(c, "评论编号无效");
  const db = c.env.DB;
  const [removed] = await db.batch(removeComments(db, [id], { userId: user.id, key: t.key }));
  return removed.meta.changes ? c.json({ success: true }) : fail(c, "评论不存在或已删除", 404, "DISCUSSION_CHANGED");
});

discussionsRouter.put("/:key/likes/:id", authAttemptBudget(60, 60, "discussion-like"), async c => {
  const t = await target(c);
  if (!t || t.policy === "off") return fail(c, "评论不可用", 403);
  const user = c.get("user");
  if (user?.workspaceAccess === "read") return fail(c, "只读账号不能点赞", 403, "WORKSPACE_FORBIDDEN");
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

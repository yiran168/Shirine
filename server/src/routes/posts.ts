import { contentWindow } from "../core/content-window";
import { fitsContentRow, tooLarge } from "../../../shared/content-size";
import { validFocus } from "../../../shared/cover-focus";
import { publicExcerpt } from "../../../shared/content-excerpt";
import { contentInteraction } from "../core/interaction";
import { validateTaxonomy } from "../core/content-taxonomy";
import { contentTags, storedTags } from "../../../shared/content-tags";
import { Hono } from "hono";
import { eq, desc, and, sql, or, lt, gt, asc } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { editToken, updateWithRevision } from "../core/editor";
import { indexPublicText, searchPosts } from "../core/post-search";
import { positiveId } from "../core/positive-id";
import { accessPasswordLimit, isAccessMode, validAccessPassword, validPointCost } from "../../../shared/content-access";
import { canEdit, canManage } from "../../../shared/workspace-access";
import { requireAuth, requireAdmin, requireEditor } from "../core/middleware";
import { initialDiscussion, validPolicy } from "../core/initial-discussion";
import { signPostGrant, verifyPostGrant } from "../core/auth";
import type { PostListDto, PostDetailDto } from "../types/dto";

export const postsRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

// List posts (with permission state)
postsRouter.get("/", async (c) => {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    const { page = "1", pageSize = "10", category, tag, search } = c.req.query();

    const p = Math.max(1, parseInt(page) || 1);
    // A response with full bodies can approach the 50 MB D1 result cap.
    // Metadata listings still use the original 500-item pagination.
    const limit = Math.max(1, Math.min(c.req.query("view")==="metadata" ? 500 : 10, parseInt(pageSize) || 10));
    const offset = (p - 1) * limit;

    // Filter conditions
    const conditions = [];
    // Only admins can see drafts
    const isAdmin = user && (user.role === "superadmin" || user.role === "admin");
    const dashboard = isAdmin && c.req.query("public") !== "1";
    if (!dashboard) {
      conditions.push(eq(schema.posts.draft, 0));
    }
    if (category) {
      conditions.push(eq(schema.posts.category, category));
    }
    if (tag) {
      // Tags stored as JSON array string, e.g. ["Astro", "Cloudflare"]
      conditions.push(sql`instr(${schema.posts.tags}, ${JSON.stringify(tag)}) > 0`);
    }
    if (search?.trim()) {
      if (search.length > 120) return c.json({ success: false, error: "搜索关键词请限制在 120 个字符以内" }, 400);
      conditions.push(await searchPosts(db, search, !!isAdmin, !!user));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const metadata = c.req.query("view") === "metadata";
    const orderBy=[desc(schema.posts.pinned),desc(schema.posts.createdAt),desc(schema.posts.id)];
    const window = c.req.query("window")==="1"
      ? await contentWindow(db,schema.posts,whereClause,orderBy,c.req.query("offset"),metadata ? 500 : 100,metadata)
      : undefined;
    const options = { where:whereClause, orderBy, limit:window?.limit ?? limit, offset:window?.offset ?? offset };
    // Listing and tag administration do not need hundreds of full Markdown bodies.
    const allPosts = metadata
      ? await db.query.posts.findMany({
          ...options,
          columns: { content: false },
          extras: {
            ...(dashboard ? { commentCount: sql<number>`(SELECT count(*) FROM discussion_comments AS dc
              WHERE dc.thread_key = 'post:' || "posts"."id" AND dc.deleted = 0)`.as("comment_count") } : {}),
            memberBlock: sql<number>`instr(${schema.posts.content}, ':::') > 0
              AND instr(${schema.posts.content}, 'login') > 0`.as("member_block"),
            preview: sql<string>`substr(${schema.posts.content}, 1, 220)`.as("preview"),
            wordCount: sql<number>`length(replace(replace(replace(replace(${schema.posts.content},
              ' ', ''), char(9), ''), char(10), ''), char(13), ''))`.as("word_count"),
          },
        })
      : await db.query.posts.findMany(options);

    const countRes = window ? [] : await db
      .select({ count: sql<number>`count(*)` })
      .from(schema.posts)
      .where(whereClause);
    const total = countRes[0]?.count ?? 0;

    // Keep purchases and draft comparisons scoped to this window, even for long-lived accounts.
    const pageIds = JSON.stringify(allPosts.map(post => post.id));
    let unlockedPostIds = new Set<number>();
    if (user && allPosts.some(post => post.permissionType === "points_required")) {
      const userUnlocks = await db.query.postUnlocks.findMany({
        columns: { postId: true },
        where: and(eq(schema.postUnlocks.userId, user.id),
          sql`${schema.postUnlocks.postId} IN (SELECT value FROM json_each(${pageIds}))`),
      });
      unlockedPostIds = new Set(userUnlocks.map((u) => u.postId));
    }

    // Only the current editor's changed working copies belong in the dashboard.
    // Compare inside D1, so listing never downloads another copy of any body.
    const pending = new Set<number>();
    if (metadata && dashboard && user && canEdit(user) && allPosts.length) {
      const rows = await c.env.DB.prepare(`SELECT p.id FROM editor_drafts d
        JOIN posts p ON p.id = d.post_id
        WHERE d.user_id = ? AND p.draft = 0 AND p.id IN (SELECT value FROM json_each(?))
          AND d.updated_at > unixepoch()-2592000 AND (
          json_extract(d.document, '$.content') IS NOT p.content OR
          coalesce(json_extract(d.document, '$.title'), p.title) IS NOT p.title OR
          coalesce(json_extract(d.document, '$.description'), p.description) IS NOT p.description OR
          coalesce(json_extract(d.document, '$.image'), p.image) IS NOT p.image OR
          coalesce(json_extract(d.document, '$.coverFocus'), p.cover_focus) IS NOT p.cover_focus OR
          coalesce(json_extract(d.document, '$.category'), p.category) IS NOT p.category OR
          (json_extract(d.document, '$.tags') IS NOT NULL AND json_extract(d.document, '$.tags') IS NOT
            coalesce((SELECT group_concat(value, ', ') FROM json_each(CASE WHEN json_valid(p.tags) THEN p.tags ELSE '[]' END)), ''))
        )`).bind(user.id,pageIds).all<{id: number}>();
      for (const { id } of rows.results) pending.add(id);
    }

    // Map posts with permission flags
    const grants = readPostGrants(c.req.header("Cookie") || "");
    const postsWithPerms: PostListDto[] = await Promise.all(allPosts.map(async (post) => {
      const hasPassword = postRequiresPassword(post);
      const grant = hasPassword ? extractPostGrant(c, post.id, grants) : undefined;
      const access = await resolvePostAccess(post, user, grant, db, c.env.JWT_SECRET, unlockedPostIds);
      const { allGatesSatisfied: isUnlocked, lockReason } = access;
      const isPurchased = post.permissionType === "points_required" && unlockedPostIds.has(post.id);

      const parsedTags = storedTags(post.tags);
      const content = "content" in post ? post.content : "";
      const words = "wordCount" in post ? post.wordCount : content.replace(/\s+/g, "").length;

      return {
        id: post.id,
        slug: post.slug,
        alias: post.alias,
        permalink: post.permalink,
        title: post.title,
        lang: post.lang || "",
        description: post.hideHomeContent === 1 && hasPassword ? "" : post.description,
        image: post.image,
        coverFocus: post.coverFocus,
        category: post.category,
        tags: parsedTags,
        pinned: post.pinned === 1,
        draft: post.draft === 1,
        permissionType: post.permissionType as any,
        requiredPoints: post.requiredPoints,
        isUnlocked,
        requiresPassword: hasPassword,
        hideHomeContent: post.hideHomeContent === 1,
        isPurchased,
        isAuthenticated: Boolean(user),
        lockReason,
        words,
        ...(metadata && dashboard && !post.draft ? { publishedAt: post.publishedAt ?? post.createdAt } : {}),
        ...("commentCount" in post && typeof post.commentCount === "number" ? { commentCount: post.commentCount } : {}),
        ...(pending.has(post.id) ? { unpublishedChanges: true } : {}),
        ...("memberBlock" in post && post.memberBlock ? { hasMemberContent: true } : {}),
        ...("preview" in post && !post.memberBlock && !post.description?.trim()
          && post.permissionType === "public" && !hasPassword && !post.draft
          ? { excerpt: publicExcerpt(post.preview) } : {}),
        // Show the real badge, but keep protected bodies out of public indexes.
        content: isUnlocked && (!hasPassword || isAdmin) ? content : "",
        commentEnabled: post.commentEnabled === 1,
        createdAt: post.createdAt,
        updatedAt: post.updatedAt,
      };
    }));

    return c.json({
      success: true,
      data: postsWithPerms,
      ...(window ? {nextOffset:window.nextOffset} : {pagination: {
        page: p,
        pageSize: limit,
        total,
        totalPages: Math.ceil(total / limit),
      }}),
    });
  } catch (err: any) {
    console.error("List posts error:", err instanceof Error ? err.name : "Unexpected error");
    return c.json({ success: false, error: "Failed to fetch posts" }, 500);
  }
});

interface ResolvedPostAccess {
  draftPassed: boolean;
  passwordPassed: boolean;
  authPassed: boolean;
  purchasePassed: boolean;
  allGatesSatisfied: boolean;
  lockReason: "" | "password_required" | "login_required" | "points_required";
}

type AccessPost = Pick<typeof schema.posts.$inferSelect,
  "id" | "uid" | "permissionType" | "draft" | "encrypted" | "password" | "passwordVersion">;

function postRequiresPassword(post: AccessPost) {
  return post.permissionType === "password" || post.encrypted === 1 || Boolean(post.password);
}

export async function resolvePostAccess(
  post: AccessPost,
  user: { id: number; role: string } | undefined,
  grant: string | undefined,
  db: ReturnType<typeof getDb>,
  jwtSecret: string,
  unlockedIds?: ReadonlySet<number>
): Promise<ResolvedPostAccess> {
  const isAdmin = user && (user.role === "superadmin" || user.role === "admin");
  const isAuthor = user && post.uid && user.id === post.uid;
  const isPrivileged = Boolean(isAdmin || isAuthor);

  // 1. Draft Gate
  const draftPassed = post.draft === 0 || Boolean(isAdmin);

  // 2. Password Gate
  const hasPassword = postRequiresPassword(post);
  let passwordPassed = true;
  if (hasPassword && !isPrivileged) {
    if (grant) {
      passwordPassed = await verifyPostGrant(
        grant,
        post.id,
        post.passwordVersion ?? 1,
        user ? user.id : null,
        jwtSecret
      );
    } else {
      passwordPassed = false;
    }
  }

  // 3. Auth Gate
  let authPassed = true;
  if (post.permissionType === "login_required" && !isPrivileged) {
    authPassed = Boolean(user);
  }

  // 4. Purchase Gate
  let purchasePassed = true;
  if (post.permissionType === "points_required" && !isPrivileged) {
    if (!user) {
      purchasePassed = false;
    } else if (unlockedIds) {
      purchasePassed = unlockedIds.has(post.id);
    } else {
      const unlock = await db.query.postUnlocks.findFirst({
        where: and(
          eq(schema.postUnlocks.userId, user.id),
          eq(schema.postUnlocks.postId, post.id)
        ),
      });
      purchasePassed = Boolean(unlock);
    }
  }

  let lockReason: "" | "password_required" | "login_required" | "points_required" = "";
  if (!passwordPassed) {
    lockReason = "password_required";
  } else if (!purchasePassed) {
    lockReason = "points_required";
  } else if (!authPassed) {
    lockReason = "login_required";
  }

  const allGatesSatisfied = Boolean(draftPassed && passwordPassed && authPassed && purchasePassed);

  return {
    draftPassed,
    passwordPassed,
    authPassed,
    purchasePassed,
    allGatesSatisfied,
    lockReason,
  };
}

function readPostGrants(cookie: string): Record<string, string> {
  const encoded = cookie.match(/(?:^|;\s*)shirine_post_grants=([^;]+)/)?.[1];
  if (!encoded) return {};
  try {
    const parsed = JSON.parse(decodeURIComponent(encoded));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const grants: Record<string, string> = {};
      for (const [id, value] of Object.entries(parsed)) {
        if (positiveId(id) && typeof value === "string" && value) grants[id] = value;
      }
      return grants;
    }
  } catch { /* Malformed cookies carry no access. */ }
  return {};
}

export function extractPostGrant(c: any, postId: number, knownGrants?: Record<string, string>): string | undefined {
  const headerGrant = c.req.header("X-Post-Grant");
  if (headerGrant) return headerGrant;

  const cookieHeader = c.req.header("Cookie") || "";
  const saved = (knownGrants ?? readPostGrants(cookieHeader))[postId];
  if (saved) return saved;

  // 2. Legacy fallback: shirine_post_grant_<id>=<grant>
  const matchSingle = cookieHeader.match(new RegExp(`shirine_post_grant_${postId}=([^;]+)`));
  if (matchSingle) return matchSingle[1];

  return undefined;
}

// Legacy URLs accept an ID or an alias. A resolved ID from an editor or
// unlock form must stop at a missing row, even when a numeric alias exists.
async function resolvePost(db: ReturnType<typeof getDb>, key = "", by?: string) {
  if (!key) return undefined;
  const exactId = positiveId(key);
  const findId = (id: number) => db.query.posts.findFirst({ where: eq(schema.posts.id, id) });
  if (by === "id") return exactId ? findId(exactId) : undefined;

  // Hono has already decoded the path parameter.
  const clean = key.trim().replace(/^\/+|\/+$/g, "").replace(/\.(md|mdx|html)$/i, "");
  if (!clean) return undefined;
  const id = positiveId(clean);
  if (by !== "slug" && id) {
    const match = await findId(id);
    if (match) return match;
  }
  const match = await db.query.posts.findFirst({
    where: or(
      eq(schema.posts.slug, clean), eq(schema.posts.slug, key),
      eq(schema.posts.alias, clean), eq(schema.posts.alias, key),
      eq(schema.posts.permalink, clean), eq(schema.posts.permalink, `/${clean}`),
      eq(schema.posts.permalink, key),
    ),
    orderBy: [sql`CASE WHEN ${schema.posts.slug} = ${clean} THEN 0 ELSE 1 END`, schema.posts.id],
  });
  return !match && by === "slug" && id ? findId(id) : match;
}

async function getPostDetailResponse(c: any, slugOrId: string, preferSlug = false) {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    const post = await resolvePost(db, slugOrId, preferSlug ? "slug" : c.req.query("by"));
    if (!post) return c.json({ success: false, error: "Post not found" }, 404);

    const grant = extractPostGrant(c, post.id);

    const access = await resolvePostAccess(
      post,
      user,
      grant,
      db,
      c.env.JWT_SECRET
    );

    if (!access.draftPassed) {
      return c.json({ success: false, error: "Post not published" }, 404);
    }

    const isUnlocked = access.allGatesSatisfied;
    const lockReason = access.lockReason;
    const isAdmin = Boolean(user && (user.role === "superadmin" || user.role === "admin"));

    // Use the id as a stable tie-breaker for posts published in the same second.
    const visible = isAdmin ? undefined : eq(schema.posts.draft, 0);
    const sameTime = eq(schema.posts.createdAt, post.createdAt);
    const [prevPost, nextPost, author, viewer, interaction] = await Promise.all([
      db.query.posts.findFirst({
        where: and(visible, or(
          lt(schema.posts.createdAt, post.createdAt),
          and(sameTime, lt(schema.posts.id, post.id)),
        )),
        orderBy: [desc(schema.posts.createdAt), desc(schema.posts.id)],
        columns: { id: true, slug: true, title: true },
      }),
      db.query.posts.findFirst({
        where: and(visible, or(
          gt(schema.posts.createdAt, post.createdAt),
          and(sameTime, gt(schema.posts.id, post.id)),
        )),
        orderBy: [asc(schema.posts.createdAt), asc(schema.posts.id)],
        columns: { id: true, slug: true, title: true },
      }),
      post.uid ? db.query.users.findFirst({
        where: eq(schema.users.id, post.uid),
        columns: { id: true, username: true, nickname: true, avatar: true },
      }) : null,
      user ? db.query.users.findFirst({
        where: eq(schema.users.id, user.id),
        columns: { points: true },
      }) : null,
      isUnlocked && post.commentEnabled ? contentInteraction(c, "post:" + post.id) : undefined,
    ]);
    const userPoints = viewer?.points ?? 0;
    const isPurchased = Boolean(user && !isAdmin && user.id !== post.uid &&
      post.permissionType === "points_required" && access.purchasePassed);

    const parsedTags = storedTags(post.tags);
    const hasPassword = postRequiresPassword(post);

    const postDetail: PostDetailDto = {
      interaction,
      editToken: isAdmin ? await editToken(post) : undefined,
      id: post.id,
      slug: post.slug,
      alias: post.alias,
      permalink: post.permalink,
      title: post.title,
      description: post.hideHomeContent === 1 && hasPassword && !isUnlocked ? "" : post.description,
      image: post.image,
      coverFocus: post.coverFocus,
      category: post.category,
      tags: parsedTags,
      pinned: post.pinned === 1,
      draft: post.draft === 1,
      commentEnabled: post.commentEnabled === 1,
      permissionType: post.permissionType as any,
      requiredPoints: post.requiredPoints,
      content: isUnlocked ? post.content : null,
      isUnlocked,
      isLocked: !isUnlocked,
      lockReason,
      requiresPassword: hasPassword,
      passwordHint: post.passwordHint || undefined,
      hideHomeContent: post.hideHomeContent === 1,
      isPurchased,
      isAuthenticated: Boolean(user),
      words: post.content ? post.content.replace(/\s+/g, "").length : 0,
      encrypted: post.encrypted === 1 || hasPassword,
      password: canManage(user) ? (post.password || "") : undefined,
      prev: prevPost ? { id: prevPost.id, slug: prevPost.slug, title: prevPost.title } : null,
      next: nextPost ? { id: nextPost.id, slug: nextPost.slug, title: nextPost.title } : null,
      userPoints,
      author: author
        ? {
            id: author.id,
            username: author.username,
            nickname: author.nickname || author.username,
            avatar: author.avatar || "",
          }
        : null,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
    };

    return c.json({
      success: true,
      data: postDetail,
      post: postDetail, // Backward compatibility alias
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to fetch post" }, 500);
  }
}

// O(1) single-post query architecture via RESTful API by slug
postsRouter.get("/slug/:slug", async (c) => {
  return getPostDetailResponse(c, c.req.param("slug"), true);
});

// Post detail (by slug, alias, permalink, or numeric id)
postsRouter.get("/:slugOrId", async (c) => {
  return getPostDetailResponse(c, c.req.param("slugOrId"));
});

// Verify Post Password and issue short-lived password grant (V8-P0-03, V10-P0-09, V10-P0-10)
postsRouter.post("/:id/password/verify", async (c) => {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    const post = await resolvePost(db, c.req.param("id"), c.req.query("by"));
    if (!post) return c.json({ success: false, error: "Post not found" }, 404);

    const isAdmin = user && (user.role === "superadmin" || user.role === "admin");
    if (post.draft === 1 && !isAdmin) {
      return c.json({ success: false, error: "Post not published" }, 404);
    }

    const hasPassword = postRequiresPassword(post);
    if (!hasPassword) {
      const access = await resolvePostAccess(post, user, undefined, db, c.env.JWT_SECRET);
      return c.json({
        success: true,
        message: "This post does not require a password",
        isUnlocked: access.allGatesSatisfied,
        lockReason: access.lockReason,
        content: access.allGatesSatisfied ? post.content : null,
      });
    }

    const body = await c.req.json();
    const { password } = body;
    if (!password || typeof password !== "string" || password.length > accessPasswordLimit) {
      return c.json({ success: false, error: "密码格式不正确" }, 400);
    }
    if (password !== post.password) {
      return c.json({ success: false, code: "INVALID_PASSWORD", error: "密码错误，请重新输入" }, 401);
    }

    const grant = await signPostGrant(
      post.id,
      post.passwordVersion ?? 1,
      user ? user.id : null,
      c.env.JWT_SECRET
    );

    let isLoopback = false;
    try {
      const url = new URL(c.req.url);
      isLoopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1";
    } catch {}
    const secureFlag = isLoopback ? "" : "; Secure";

    // Store in consolidated cookie shirine_post_grants (bounded to 10 entries) (V10-P0-10)
    const cookieHeader = c.req.header("Cookie") || "";
    const grantsMap = readPostGrants(cookieHeader);
    // Numeric object keys sort by ID. Always retain the newly verified post,
    // even when it is older than every entry already in the cookie.
    delete grantsMap[post.id];
    const otherIds = Object.keys(grantsMap);
    grantsMap[post.id.toString()] = grant;
    let encodedMap = encodeURIComponent(JSON.stringify(grantsMap));
    while (otherIds.length > 9 || encodedMap.length > 3900) {
      const id = otherIds.shift();
      if (id === undefined) break;
      delete grantsMap[id];
      encodedMap = encodeURIComponent(JSON.stringify(grantsMap));
    }
    c.header(
      "Set-Cookie",
      `shirine_post_grants=${encodedMap}; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200${secureFlag}`
    );

    const access = await resolvePostAccess(
      post,
      user,
      grant,
      db,
      c.env.JWT_SECRET
    );

    return c.json({
      success: true,
      grant,
      isUnlocked: access.allGatesSatisfied,
      lockReason: access.lockReason,
      content: access.allGatesSatisfied ? post.content : null,
      message: "密码验证成功",
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Password verification failed" }, 500);
  }
});

// Unlock Post with points (Zero TOCTOU Atomic batch transaction: V8-P0-01, V8-P0-02, V10-P0-21)
postsRouter.post("/:id/unlock", requireAuth, async (c) => {
  try {
    const user = c.get("user")!;
    const db = getDb(c.env.DB);
    const post = await resolvePost(db, c.req.param("id"), c.req.query("by"));
    if (!post) {
      return c.json({ success: false, error: "Post not found" }, 404);
    }

    const isAdmin = user.role === "superadmin" || user.role === "admin";
    if (post.draft === 1 && !isAdmin) {
      return c.json({ success: false, error: "Cannot unlock unpublished draft post" }, 403);
    }

    if (post.permissionType !== "points_required") {
      return c.json({
        success: false,
        error: "This post does not require points to unlock",
      }, 400);
    }

    const grant = extractPostGrant(c, post.id);

    // 1. Privileged bypass for admin or author
    if (isAdmin || user.id === post.uid) {
      const access = await resolvePostAccess(post, user, grant, db, c.env.JWT_SECRET);
      return c.json({
        success: true,
        message: "Post unlocked (privileged access)",
        isUnlocked: access.allGatesSatisfied,
        lockReason: access.lockReason,
        content: access.allGatesSatisfied ? post.content : null,
      });
    }

    // 2. Check if already unlocked
    const existingUnlock = await db.query.postUnlocks.findFirst({
      where: and(
        eq(schema.postUnlocks.userId, user.id),
        eq(schema.postUnlocks.postId, post.id)
      ),
    });
    if (existingUnlock) {
      const access = await resolvePostAccess(post, user, grant, db, c.env.JWT_SECRET);
      return c.json({
        success: true,
        message: "Post already unlocked",
        isUnlocked: access.allGatesSatisfied,
        lockReason: access.lockReason,
        content: access.allGatesSatisfied ? post.content : null,
      });
    }

    // 3. Free post unlock
    if (post.requiredPoints <= 0) {
      await db.insert(schema.postUnlocks).values({
        userId: user.id,
        postId: post.id,
        pointsSpent: 0,
      }).onConflictDoNothing();

      const access = await resolvePostAccess(post, user, grant, db, c.env.JWT_SECRET);
      return c.json({
        success: true,
        message: "Post unlocked",
        isUnlocked: access.allGatesSatisfied,
        lockReason: access.lockReason,
        content: access.allGatesSatisfied ? post.content : null,
      });
    }

    // 4. Atomic transaction using D1 batch (V8-P0-01 fix: unlock stmt executes first, deduct stmt checks points >= ?, ledger records purchase)
    const idempotencyKey = `post_unlock_${user.id}_${post.id}`;
    const stmtUnlock = c.env.DB.prepare(
      "INSERT INTO post_unlocks (user_id, post_id, points_spent, created_at) SELECT ?, ?, ?, unixepoch() FROM users WHERE id = ? AND points >= ?"
    ).bind(user.id, post.id, post.requiredPoints, user.id, post.requiredPoints);

    const stmtDeduct = c.env.DB.prepare(
      "UPDATE users SET points = points - ?, updated_at = unixepoch() WHERE id = ? AND points >= ? AND EXISTS (SELECT 1 FROM post_unlocks WHERE user_id = ? AND post_id = ?)"
    ).bind(post.requiredPoints, user.id, post.requiredPoints, user.id, post.id);

    const stmtLedger = c.env.DB.prepare(
      "INSERT INTO point_transactions (user_id, type, amount, balance_after, target_id, idempotency_key, description, created_at) SELECT ?, 'post_unlock', -?, points, ?, ?, ?, unixepoch() FROM users WHERE id = ? AND EXISTS (SELECT 1 FROM post_unlocks WHERE user_id = ? AND post_id = ?)"
    ).bind(user.id, post.requiredPoints, post.id, idempotencyKey, `Unlock post: ${post.title}`, user.id, user.id, post.id);

    let batchResults;
    try {
      batchResults = await c.env.DB.batch([stmtUnlock, stmtDeduct, stmtLedger]);
    } catch (err: any) {
      // V10-P0-21: Re-query postUnlocks to confirm whether it was actually already unlocked
      const existingUnlockAfterError = await db.query.postUnlocks.findFirst({
        where: and(
          eq(schema.postUnlocks.userId, user.id),
          eq(schema.postUnlocks.postId, post.id)
        ),
      });
      if (existingUnlockAfterError) {
        const access = await resolvePostAccess(post, user, grant, db, c.env.JWT_SECRET);
        return c.json({
          success: true,
          message: "Post already unlocked",
          isUnlocked: access.allGatesSatisfied,
          lockReason: access.lockReason,
          content: access.allGatesSatisfied ? post.content : null,
        });
      }
      throw err;
    }

    const unlockChanges = batchResults[0]?.meta?.changes ?? 0;
    const deductChanges = batchResults[1]?.meta?.changes ?? 0;

    if (unlockChanges === 0 || deductChanges === 0) {
      if (unlockChanges > 0 && deductChanges === 0) {
        await c.env.DB.prepare("DELETE FROM post_unlocks WHERE user_id = ? AND post_id = ?").bind(user.id, post.id).run();
      }
      await c.env.DB.prepare("DELETE FROM point_transactions WHERE idempotency_key = ?").bind(idempotencyKey).run();
      const currentUser = await db.query.users.findFirst({
        where: eq(schema.users.id, user.id),
      });
      const currentPoints = currentUser?.points ?? 0;
      return c.json(
        {
          success: false,
          error: `Insufficient points. You need ${post.requiredPoints} points, but have ${currentPoints}. Check in daily to earn more!`,
          requiredPoints: post.requiredPoints,
          userPoints: currentPoints,
        },
        400
      );
    }

    const updatedUser = await db.query.users.findFirst({
      where: eq(schema.users.id, user.id),
    });

    const access = await resolvePostAccess(post, user, grant, db, c.env.JWT_SECRET);

    return c.json({
      success: true,
      message: access.allGatesSatisfied
        ? `Successfully unlocked post! Spent ${post.requiredPoints} points.`
        : `Spent ${post.requiredPoints} points to purchase access. Additional password verification required to view content.`,
      remainingPoints: updatedUser?.points ?? 0,
      isUnlocked: access.allGatesSatisfied,
      lockReason: access.lockReason,
      content: access.allGatesSatisfied ? post.content : null,
    });
  } catch (err: any) {
    console.error("Unlock error:", err instanceof Error ? err.name : "Unexpected error");
    return c.json({ success: false, error: "Failed to unlock post" }, 500);
  }
});

function validPostFields(input: unknown): input is Record<string, any> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const body = input as Record<string, unknown>;
  if (["title", "content"].some(k => k in body && (typeof body[k] !== "string" || !body[k].trim()))) return false;
  if ("coverFocus" in body && !validFocus(body.coverFocus)) return false;
  if (["description", "image", "category"].some(k => k in body && typeof body[k] !== "string")) return false;
  if ("tags" in body && !Array.isArray(body.tags)) return false;
  if (["slug", "alias", "permalink"].some(k => body[k] != null && typeof body[k] !== "string")) return false;
  return ["draft", "pinned", "commentEnabled", "encrypted", "hideHomeContent"]
    .every(k => !(k in body) || typeof body[k] === "boolean" || body[k] === 0 || body[k] === 1);
}
const invalidFields = { success: false, error: "请检查文章标题、正文及其他字段格式" };

// Admin: Create Post
postsRouter.post("/", requireEditor, async (c) => {
  try {
    const user = c.get("user")!;
    const db = getDb(c.env.DB);
    const body = await c.req.json().catch(() => null);
    if (!validPostFields(body)) return c.json(invalidFields, 400);
    const {
      title,
      content,
      slug,
      alias,
      permalink,
      description = "",
      image = "",
      category = "",
      tags = [],
      pinned = false,
      draft = false,
      commentEnabled = true,
      commentPolicy,
      permissionType = "public",
      requiredPoints = 0,
      encrypted = false,
      password = "",
      passwordHint = "",
      hideHomeContent = true,
    } = body;

    if (!title || typeof title !== "string" || !title.trim()) {
      return c.json({ success: false, error: "Title is required" }, 400);
    }
    if (typeof content !== "string" || !content.trim()) {
      return c.json({ success: false, error: "Content is required" }, 400);
    }

    if (commentPolicy !== undefined && !validPolicy(commentPolicy)) {
      return c.json({ success: false, error: "评论权限无效" }, 400);
    }

    // Sanitize and derive slug
    let finalSlug = slug?.trim();
    if (!finalSlug) {
      finalSlug =
        title
          .toLowerCase()
          .replace(/[^\w\u4e00-\u9fa5]+/g, "-")
          .replace(/^-|-$/g, "") +
        "-" +
        Date.now();
    } else {
      finalSlug = finalSlug
        .replace(/[^\w\u4e00-\u9fa5\-]+/g, "-")
        .replace(/^-+|-+$/g, "");
      if (!finalSlug) return c.json(invalidFields, 400);
    }

    // Check slug uniqueness
    const existingPost = await db.query.posts.findFirst({
      where: eq(schema.posts.slug, finalSlug),
    });
    if (existingPost) {
      return c.json({ success: false, error: `Slug "${finalSlug}" is already taken` }, 409);
    }

    if (!isAccessMode(permissionType)) return c.json({ success: false, error: "文章权限类型无效" }, 400);
    if (!validPointCost(requiredPoints)) return c.json({ success: false, error: "解锁积分必须是非负整数" }, 400);
    if (!validAccessPassword(password)) {
      return c.json({ success: false, error: `文章访问密码必须是最多 ${accessPasswordLimit} 个字符的文本` }, 400);
    }
    const hasPassword = Boolean(password.trim());
    if ((permissionType === "password" || encrypted) && !hasPassword) {
      return c.json({ success: false, error: "启用密码保护时必须设置非空密码" }, 400);
    }

    const resolvedPermission = permissionType === "public" && hasPassword ? "password" : permissionType;

    const valuesToInsert = {
      slug: finalSlug,
      alias: alias?.trim() || null,
      permalink: permalink?.trim() || null,
      title: title.trim(),
      content,
      description: description?.trim() || "",
      image: image?.trim() || "",
      coverFocus: image?.trim() ? body.coverFocus || "" : "",
      category: category?.trim() || "",
      tags: JSON.stringify(contentTags(tags)),
      pinned: pinned ? 1 : 0,
      draft: draft ? 1 : 0,
      commentEnabled: (commentPolicy === undefined ? commentEnabled : commentPolicy !== "off") ? 1 : 0,
      permissionType: resolvedPermission,
      requiredPoints: Number(requiredPoints),
      encrypted: (encrypted || hasPassword) ? 1 : 0,
      password: password.trim(),
      passwordHint: hasPassword && typeof passwordHint === "string" ? passwordHint.trim() : "",
      hideHomeContent: hideHomeContent ? 1 : 0,
      passwordVersion: 1,
      uid: user.id,
    };

    if (!fitsContentRow(valuesToInsert)) return c.json(tooLarge,413);
    const createPost = async () => {
      const insert = db.insert(schema.posts).values(valuesToInsert);
      const query = insert.toSQL();
      const [created] = await c.env.DB.batch([
        c.env.DB.prepare(query.sql).bind(...query.params),
        ...(commentPolicy === undefined ? [] : [initialDiscussion(c.env.DB, "post", commentPolicy)]),
        ...(!valuesToInsert.draft && !valuesToInsert.encrypted && valuesToInsert.permissionType === "public"
          ? [indexPublicText(c.env.DB, finalSlug, content)] : []),
      ]);
      return [await db.query.posts.findFirst({ where: eq(schema.posts.id, created.meta.last_row_id) })];
    };
    let inserted;
    try {
      inserted = await createPost();
    } catch (insertErr: any) {
      if (insertErr.message?.includes("CHECK constraint failed") && valuesToInsert.permissionType === "password") {
        valuesToInsert.permissionType = "public";
        valuesToInsert.encrypted = 1;
        inserted = await createPost();
      } else {
        throw insertErr;
      }
    }

    const result = { ...inserted[0], password: undefined };
    return c.json({ success: true, data: result, post: result }, 201);
  } catch (err: any) {
    if (err.message?.includes("UNIQUE")) {
      return c.json({ success: false, error: "A post with this slug already exists" }, 409);
    }
    return c.json({ success: false, error: "Failed to create post" }, 500);
  }
});

// Admin: Update Post
postsRouter.put("/:id", requireEditor, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid post ID" }, 400);
    }

    const body = await c.req.json().catch(() => null);
    if (!validPostFields(body)) return c.json(invalidFields, 400);
    const existing = await db.query.posts.findFirst({
      where: eq(schema.posts.id, id),
    });
    if (!existing) {
      return c.json({ success: false, error: "Post not found" }, 404);
    }

    const conflict = { success: false, code: "POST_CONFLICT", error: "文章已在其他窗口修改，请备份当前文稿后重新打开，避免覆盖新版" };
    if (body.editToken !== undefined && body.editToken !== await editToken(existing)) return c.json(conflict, 409);
    const taxonomy = validateTaxonomy(body, existing);
    if (taxonomy === "invalid") return c.json(invalidFields, 400);
    if (taxonomy === "changed") return c.json(conflict, 409);

    const updates: Partial<typeof schema.posts.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (body.title !== undefined) updates.title = body.title.trim();
    if (body.slug?.trim()) {
      updates.slug = body.slug.trim().replace(/[^\w\u4e00-\u9fa5\-]+/g, "-").replace(/^-+|-+$/g, "");
      if (!updates.slug) return c.json(invalidFields, 400);
    }
    if (body.alias !== undefined) updates.alias = body.alias?.trim() || null;
    if (body.permalink !== undefined) updates.permalink = body.permalink?.trim() || null;
    // Prevent accidental content wipe (if body.content is provided, apply it)
    if (body.content !== undefined) updates.content = body.content;
    if (body.description !== undefined) updates.description = body.description;
    if (body.image !== undefined) updates.image = body.image;
    if (body.coverFocus !== undefined || (body.image !== undefined && body.image !== existing.image))
      updates.coverFocus = (updates.image ?? existing.image) ? body.coverFocus || "" : "";
    if (body.category !== undefined) updates.category = body.category;
    if (body.tags !== undefined) {
      updates.tags = JSON.stringify(contentTags(body.tags));
    }
    if (body.pinned !== undefined) updates.pinned = body.pinned ? 1 : 0;
    if (body.draft !== undefined) {
      updates.draft = body.draft ? 1 : 0;
      // Anchor an old publication before withdrawal. A genuine draft receives
      // its first publication day only when released, even on a later date.
      if (!existing.publishedAt && updates.draft !== existing.draft)
        updates.publishedAt = existing.draft ? updates.updatedAt : existing.createdAt;
    }
    if (body.commentEnabled !== undefined) updates.commentEnabled = body.commentEnabled ? 1 : 0;
    if (body.permissionType !== undefined) {
      if (!isAccessMode(body.permissionType)) return c.json({ success: false, error: "文章权限类型无效" }, 400);
      updates.permissionType = body.permissionType;
    }
    if (body.requiredPoints !== undefined) {
      if (!validPointCost(body.requiredPoints)) return c.json({ success: false, error: "解锁积分必须是非负整数" }, 400);
      updates.requiredPoints = Number(body.requiredPoints);
    }
    if (body.passwordHint !== undefined) updates.passwordHint = typeof body.passwordHint === "string" ? body.passwordHint.trim() : "";
    if (body.hideHomeContent !== undefined) updates.hideHomeContent = body.hideHomeContent ? 1 : 0;

    // Password & Encrypted changes with passwordVersion invalidation (V10-P0-09, V10-P0-20)
    let passwordChanged = false;
    if (body.password !== undefined) {
      if (!validAccessPassword(body.password)) {
        return c.json({ success: false, error: `文章访问密码必须是最多 ${accessPasswordLimit} 个字符的文本` }, 400);
      }
      const newPwd = body.password.trim();
      if (newPwd !== (existing.password || "")) {
        updates.password = newPwd;
        passwordChanged = true;
      }
    }
    if (body.encrypted !== undefined) {
      const newEncrypted = body.encrypted ? 1 : 0;
      if (newEncrypted !== existing.encrypted) {
        updates.encrypted = newEncrypted;
        passwordChanged = true;
      }
    }
    if (updates.password && updates.password.length > 0) {
      updates.encrypted = 1;
    }
    if (!(updates.password ?? existing.password)) updates.passwordHint = "";
    if (((updates.permissionType ?? existing.permissionType) === "password" || (updates.encrypted ?? existing.encrypted) === 1) && !(updates.password ?? existing.password)?.trim()) {
      return c.json({ success: false, error: "启用密码保护时必须设置非空密码；取消保护请同时切换访问权限" }, 400);
    }
    if (passwordChanged) {
      updates.passwordVersion = (existing.passwordVersion || 1) + 1;
    }

    if (!fitsContentRow({...existing,...updates})) return c.json(tooLarge,413);
    const savePost = () => updateWithRevision(c.env.DB, db, existing, updates);
    let updated;
    try {
      updated = await savePost();
    } catch (updateErr: any) {
      if (updateErr.message?.includes("CHECK constraint failed") && updates.permissionType === "password") {
        updates.permissionType = "public";
        updates.encrypted = 1;
        updated = await savePost();
      } else {
        throw updateErr;
      }
    }

    if (!updated) return c.json(conflict, 409);
    if (body.taxonomyOnly === true) return c.json({ success: true });
    const result = { ...updated, password: undefined };
    return c.json({ success: true, data: result, post: result });
  } catch (err: any) {
    if (err.message?.includes("UNIQUE")) {
      return c.json({ success: false, error: "A post with this slug already exists" }, 409);
    }
    return c.json({ success: false, error: "Failed to update post" }, 500);
  }
});

// Admin: Delete Post
postsRouter.delete("/:id", requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid post ID" }, 400);
    }

    const existing = await db.query.posts.findFirst({
      where: eq(schema.posts.id, id),
    });
    if (!existing) {
      return c.json({ success: false, error: "Post not found" }, 404);
    }

    await db.delete(schema.posts).where(eq(schema.posts.id, id));
    return c.json({ success: true, message: "Post deleted successfully" });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to delete post" }, 500);
  }
});

import { recordChange } from "../core/journal";
import { calendarSpan, dayStart, siteDay, weekStart, type WritingCount } from "../../../shared/writing-calendar";
import { Hono } from "hono";
import { eq, desc, sql, or } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { positiveId } from "../core/positive-id";
import { canEdit, canManage, validWorkspaceAccess, workspaceAccess } from "../../../shared/workspace-access";
import { matchReader, requireAdmin, requireEditor, requireReader } from "../core/middleware";
import { editions } from "./editions";
import { editorRouter } from "./editor";
import { writingList } from "../core/writing-list";
import { pendingPublicText } from "../core/post-search";
import { inboxBadge } from "../core/inbox-groups";
import { deploymentStatus } from "../core/deployment-status";
import { metrics, performanceRows, setCounting } from "../core/content-performance";
import { activeAutosave,activeReview } from "../core/content-lifecycle";
import { inboxStats } from "../core/inbox";
import { workbenchRouter } from "./workbench";
import { writingRouter } from "./writing";
import { configRouter } from "./config";
import type { AdminStatsDto } from "../types/dto";

export const adminRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

// Every route requires a workspace account. Sensitive operations remain
// restricted to management, including the legacy /admin/config aliases.
adminRouter.use("*", requireReader);
adminRouter.use("/config/*", requireAdmin);
adminRouter.use("/editor/*", requireEditor, matchReader);
adminRouter.use("/writing/*", matchReader);
adminRouter.use("/editions/*", matchReader);
adminRouter.use("/ai/*", requireEditor);
adminRouter.use("/users/*", requireAdmin);

// Mount config router for admin/config endpoints (V10-P0-04)
adminRouter.route("/config", configRouter);

// Lists remain available to read-only staff, but never fall back to public
// cards after session expiry. Document and draft reads require editor access.
adminRouter.get("/writing/:tab", async c => {
  const tab = c.req.param("tab");
  const { before: cursor, item: selected } = c.req.query();
  const before = cursor === undefined ? undefined : positiveId(cursor);
  const item = selected === undefined ? undefined : positiveId(selected);
  if ((tab !== "posts" && tab !== "moments") || before === null || item === null || (before && item))
    return c.json({ success: false, error: "Invalid writing list" }, 400);
  const result = await writingList(c.env.DB, c.get("user")!, tab, { before, item });
  return c.json(item ? { ...result, item } : result);
});

adminRouter.get("/deployment", async c => {
  c.header("Cache-Control", "private, no-store");
  if (c.get("user")?.role !== "superadmin")
    return c.json({ success:false, error:"Owner only" },403);
  return c.json({ success: true, data: await deploymentStatus(c.env) });
});

adminRouter.get("/performance", async c => {
  const range = c.req.query("range") ?? "7";
  const order = metrics.find(metric => metric === (c.req.query("order") ?? "comments"));
  if (!order || (range !== "7" && range !== "30"))
    return c.json({ success: false, error: "Invalid period or metric" }, 400);
  c.header("Cache-Control", "private, no-store");
  return c.json({ success: true, data: await performanceRows(c.env.DB,range === "7" ? 7 : 30,order) });
});

adminRouter.put("/performance", requireAdmin, async c => {
  const body = await c.req.json().catch(() => null);
  if (typeof body?.enabled !== "boolean") return c.json({ success: false, error: "Invalid setting" }, 400);
  await setCounting(c.env.DB,body.enabled);
  return c.json({ success: true });
});

// Bounded, aggregate-only calendar. No content, tracking or draft data.
adminRouter.get("/writing-calendar", async c => {
  const value = c.req.query("week");
  const today = siteDay();
  const current = weekStart(today);
  const week = value === undefined ? current : Number(value);
  if (!Number.isInteger(week) || week < 4 || week > current || weekStart(week) !== week)
    return c.json({ success: false, error: "Invalid week" }, 400);
  const start = week + 7 - calendarSpan;
  const from = dayStart(start), to = dayStart(Math.min(week + 7, today + 1));
  const queries = (["posts", "moments"] as const).map(table =>
    c.env.DB.prepare(`SELECT '${table}' AS kind,'published' AS measure,
      (coalesce(published_at,created_at)+28800)/86400 AS day,count(*) AS total
    FROM ${table} WHERE draft=0 AND coalesce(published_at,created_at)>=?
      AND coalesce(published_at,created_at)<? GROUP BY day
    UNION ALL
    SELECT '${table}', 'updated', (updated_at+28800)/86400 AS day, count(*) FROM ${table}
    WHERE draft=0 AND updated_at>=? AND updated_at<? AND
      (coalesce(published_at,created_at)+28800)/86400 < (updated_at+28800)/86400
    GROUP BY day`).bind(from, to, from, to));
  const rows = await c.env.DB.batch<WritingCount>(queries);
  return c.json({ success: true, data: { today, start, week, counts: rows.flatMap(r => r.results) } });
});

// Dashboard Overview Statistics
adminRouter.get("/stats", async (c) => {
  try {
    // One D1 round trip keeps dashboard totals consistent during concurrent writes.
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });
    const today = formatter.format(new Date());

    const db = c.env.DB;
    const counts = db.prepare(`
      SELECT (SELECT count(*) FROM posts WHERE NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='post' AND target_id=posts.id)) AS postsCount,
             (SELECT count(*) FROM users) AS usersCount,
             (SELECT count(*) FROM albums WHERE NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='album' AND target_id=albums.id)) AS albumsCount,
             (SELECT count(*) FROM moments WHERE NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='moment' AND target_id=moments.id)) AS momentsCount,
             (SELECT coalesce(sum(points), 0) FROM users WHERE role='user') AS totalPoints,
             (SELECT count(*) FROM checkin_records WHERE checkin_date=?) AS checkinToday
    `).bind(today);
    const detailed = c.req.query("activity") === "1";
    // Align day boundaries with check-ins in Shanghai. Return aggregate counts only.
    const last = siteDay();
    const start = dayStart(last - 29);
    const viewer = c.get("user")!;
    const queries = [counts];
    if (detailed) queries.push(
      db.prepare(`SELECT inbox.*, (SELECT count(*) FROM posts WHERE draft=1 AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='post' AND target_id=posts.id)) AS drafts,
        (${pendingPublicText}) AS searchPending,
        (SELECT count(*) FROM post_reviews WHERE ${activeReview} AND state='pending' AND (reviewer_id IS NULL OR reviewer_id=?) AND ?=1) AS assigned,
        (SELECT count(*) FROM post_reviews WHERE ${activeReview} AND state='returned' AND user_id=? AND ?=1) AS returned,
        (SELECT count(*) FROM friends WHERE accepted=0 AND return_reason='') AS friends FROM (${inboxStats}) inbox`)
        .bind(viewer.id,Number(canManage(viewer)),viewer.id,Number(canEdit(viewer))),
      db.prepare(`SELECT slot,updated_at AS updatedAt,
        substr(coalesce(nullif(json_extract(document,'$.title'),''),json_extract(document,'$.content'),''),1,70) AS title
        FROM editor_drafts WHERE ${activeAutosave} AND user_id=? AND updated_at>unixepoch()-2592000
        ORDER BY updated_at DESC,slot LIMIT 6`).bind(c.get("user")!.id),
      db.prepare(`SELECT 'posts' kind, (coalesce(published_at,created_at)+28800)/86400 day, count(*) total FROM posts
          WHERE draft=0 AND coalesce(published_at,created_at)>=? GROUP BY day
        UNION ALL SELECT 'moments', (coalesce(published_at,created_at)+28800)/86400 day, count(*) FROM moments
          WHERE draft=0 AND coalesce(published_at,created_at)>=? GROUP BY day
        UNION ALL SELECT 'comments', (created_at+28800)/86400 day, count(*) FROM discussion_comments
          WHERE deleted=0 AND created_at>=? GROUP BY day
        UNION ALL SELECT 'likes', (created_at+28800)/86400 day, count(*) FROM discussion_reactions
          WHERE created_at>=? GROUP BY day
        UNION ALL SELECT 'users', (created_at+28800)/86400 day, count(*) FROM users
          WHERE role='user' AND created_at>=? GROUP BY day`).bind(start, start, start, start, start),
    );
    if (detailed) queries.push(inboxBadge(db, c.get("user")!.id));
    const [countResult, inbox, drafts, activity, badge] = await db.batch<Record<string, unknown>>(queries);
    const totals = countResult.results[0] as Record<string, number> | undefined;
    if (!totals) throw new Error("Dashboard totals unavailable");
    const { postsCount, usersCount, albumsCount, momentsCount } = totals;

    const stats: AdminStatsDto = {
      posts: postsCount,
      users: usersCount,
      albums: albumsCount,
      moments: momentsCount,
      totalPosts: postsCount,
      totalUsers: usersCount,
      totalAlbums: albumsCount,
      totalMoments: momentsCount,
      totalPoints: totals.totalPoints,
      checkinToday: totals.checkinToday,
    };

    return c.json({
      success: true,
      data: stats,
      stats, // Backward compatibility alias (#21)
      ...(detailed ? { overview: {
        last, inbox: { ...inbox.results[0], unread: badge.results[0]?.unread ?? 0 }, drafts: drafts.results, activity: activity.results,
        // Reuse D1 metadata. Never scan the bucket or the database for a size estimate.
        ...(canManage(c.get("user")) && countResult.meta.size_after > 0
          ? { databaseBytes: countResult.meta.size_after } : {}),
      } } : {}),
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to fetch stats" }, 500);
  }
});

// List Users
adminRouter.get("/users", async (c) => {
  try {
    const db = getDb(c.env.DB);
    const { page = "1", pageSize = "20", search = "" } = c.req.query();

    const p = Math.max(1, parseInt(page) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(pageSize) || 20));
    const offset = (p - 1) * limit;

    const whereClause = search
      ? or(
          sql`instr(lower(${schema.users.username}), lower(${search})) > 0`,
          sql`instr(lower(${schema.users.nickname}), lower(${search})) > 0`
        )
      : undefined;

    const usersList = await db.query.users.findMany({
      where: whereClause,
      orderBy: [desc(schema.users.createdAt), desc(schema.users.id)],
      limit,
      offset,
      columns: {
        id: true,
        username: true,
        nickname: true,
        avatar: true,
        role: true,
        workspaceAccess: true,
        points: true,
        status: true,
        lastCheckinDate: true,
        checkinStreak: true,
        createdAt: true,
      },
    });

    const countRes = await db
      .select({ count: sql<number>`count(*)` })
      .from(schema.users)
      .where(whereClause);
    const total = countRes[0]?.count ?? 0;

    return c.json({
      success: true,
      data: usersList.map(user => ({ ...user, workspaceAccess: workspaceAccess(user) })),
      pagination: {
        page: p,
        pageSize: limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to list users" }, 500);
  }
});

// Adjust User Points (Atomic update #105, supports PUT and POST)
const handleAdjustUserPoints = async (c: any) => {
  try {
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid user ID" }, 400);
    }

    const body = await c.req.json();
    const { delta, exactPoints, amount, description } = body;

    const user = await db.query.users.findFirst({
      where: eq(schema.users.id, id),
    });
    if (!user) {
      return c.json({ success: false, error: "User not found" }, 404);
    }

    const currentUser = c.get("user")!;
    if (user.role === "superadmin" && currentUser.role !== "superadmin") {
      return c.json({ success: false, error: "Only superadmin can adjust superadmin points" }, 403);
    }
    if (user.role !== "user") {
      return c.json({ success: false, error: "Administrator accounts do not participate in the points system" }, 403);
    }

    const raw = exactPoints ?? amount ?? delta;
    // Preserve existing numeric-input normalization while computing balances atomically.
    const value = parseInt(raw) || 0;
    if (!Number.isSafeInteger(value) || Math.abs(value) > 1_000_000_000) {
      return c.json({ success: false, error: "Points adjustment must be an integer within the supported range" }, 400);
    }
    const key = `admin_adjust_${currentUser.id}_${user.id}_${crypto.randomUUID()}`;
    // Compute both the change and its balance from the same database snapshot.
    // D1 batch commits the ledger and the balance together, including concurrent requests.
    const target = exactPoints !== undefined ? "max(0, ?)" : "max(0, points + ?)";
    const stmtLedger = c.env.DB.prepare(
      `INSERT INTO point_transactions (user_id, type, amount, balance_after, target_id, idempotency_key, description, created_at)
       SELECT id, 'admin_adjust', ${target} - points, ${target}, ?, ?, ?, unixepoch()
       FROM users WHERE id = ? AND role = 'user' AND ${target} != points`
    ).bind(value, value, currentUser.id, key, String(description || `Admin adjustment by ${currentUser.username}`), id, value);
    const stmtUser = c.env.DB.prepare(
      "UPDATE users SET points = (SELECT balance_after FROM point_transactions WHERE idempotency_key = ?), updated_at = unixepoch() WHERE id = ? AND role = 'user' AND EXISTS (SELECT 1 FROM point_transactions WHERE idempotency_key = ?)"
    ).bind(key, id, key);
    await c.env.DB.batch([stmtLedger, stmtUser,
      c.env.DB.prepare(`INSERT INTO change_journal(actor,kind,target_id,action,changes_json)
        SELECT ?,'user',user_id,'edit',json_array(json_object('key','points','before',balance_after-amount,'after',balance_after))
        FROM point_transactions WHERE idempotency_key=?`).bind(currentUser.id,key),
    ]);

    const updatedUser = await db.query.users.findFirst({
      where: eq(schema.users.id, id),
      columns: { points: true },
    });

    return c.json({
      success: true,
      message: `Points updated to ${updatedUser?.points ?? 0}`,
      currentPoints: updatedUser?.points ?? 0,
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to update points" }, 500);
  }
};

adminRouter.put("/users/:id/points", handleAdjustUserPoints);
adminRouter.post("/users/:id/points", handleAdjustUserPoints);

// Recheck the authorization snapshot in the write, in case another
// manager changed this account after the role hierarchy check.
function sameAccount(account: typeof schema.users.$inferSelect) {
  return sql`${schema.users.id}=${account.id} AND ${schema.users.sessionVersion}=${account.sessionVersion}
    AND ${schema.users.role}=${account.role} AND ${schema.users.workspaceAccess}=${account.workspaceAccess}`;
}

// Change User Role (supports superadmin, admin, user #67, #68)
adminRouter.put("/users/:id/role", async (c) => {
  try {
    const currentUser = c.get("user")!;
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid user ID" }, 400);
    }

    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return c.json({ success: false, error: "Invalid request body" }, 400);
    }
    const { role } = body;

    if (id === currentUser.id) {
      return c.json({ success: false, error: "Cannot change your own role" }, 400);
    }

    const owner = currentUser.role === "superadmin";
    const level = body.workspaceAccess;
    if (!owner && (role === "superadmin" || (role === "admin" && level !== "read" && level !== "edit"))) {
      return c.json({ success: false, error: "Only superadmin can change user roles to management" }, 403);
    }

    const targetUser = await db.query.users.findFirst({
      where: eq(schema.users.id, id),
    });
    if (!targetUser) {
      return c.json({ success: false, error: "User not found" }, 404);
    }

    if (role !== "superadmin" && role !== "admin" && role !== "user") {
      return c.json({ success: false, error: "Invalid role. Must be 'superadmin', 'admin', or 'user'" }, 400);
    }

    if (targetUser.role === "superadmin" || (!owner && canManage(targetUser))) {
      return c.json({ success: false, error: "Cannot change management account" }, 403);
    }
    if (level !== undefined && (role !== "admin" || !validWorkspaceAccess(level))) {
      return c.json({ success: false, error: "Invalid workspace access" }, 400);
    }
    // A stale user list must never elevate another manager or undo a newer decision.
    const previous = targetUser.role === "admin" ? workspaceAccess(targetUser) : targetUser.role;
    if (body.previous !== undefined && body.previous !== previous) {
      return c.json({ success: false, error: "Account access changed. Reload the user list." }, 409);
    }
    const access = role === "admin" ? level ?? (targetUser.role === "admin" ? previous : "manage") : "manage";
    if (!validWorkspaceAccess(access)) return c.json({ success: false, error: "Invalid workspace access" }, 400);
    const [updated] = await db.update(schema.users).set({
      role, workspaceAccess: access, sessionVersion: sql`${schema.users.sessionVersion} + 1`, updatedAt: new Date(),
    }).where(sameAccount(targetUser))
      .returning({ id: schema.users.id });
    if (!updated) return c.json({ success: false, error: "User changed. Please refresh." }, 409);
    await recordChange(c,"user",id,"edit",targetUser,{role,workspaceAccess:access});
    return c.json({ success: true, message: `User role changed to ${role}` });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to change role" }, 500);
  }
});

// Change User Status (Ban / Unban)
adminRouter.put("/users/:id/status", async (c) => {
  try {
    const currentUser = c.get("user")!;
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid user ID" }, 400);
    }

    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return c.json({ success: false, error: "Invalid request body" }, 400);
    }
    const { status } = body;

    if (id === currentUser.id) {
      return c.json({ success: false, error: "Cannot ban your own account" }, 400);
    }

    const targetUser = await db.query.users.findFirst({
      where: eq(schema.users.id, id),
    });
    if (!targetUser) {
      return c.json({ success: false, error: "User not found" }, 404);
    }

    // Role hierarchy check (#P0-19, P1-58)
    if (targetUser.role === "superadmin") {
      return c.json({ success: false, error: "Cannot modify superadmin account status" }, 403);
    }
    if (targetUser.role === "admin" && currentUser.role !== "superadmin") {
      return c.json({ success: false, error: "Only superadmin can modify admin account status" }, 403);
    }

    if (status !== "active" && status !== "banned") {
      return c.json({ success: false, error: "Invalid status. Must be 'active' or 'banned'" }, 400);
    }

    const [updated] = await db
      .update(schema.users)
      .set({
        status,
        sessionVersion: sql`${schema.users.sessionVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(sameAccount(targetUser)).returning({ id: schema.users.id });
    if (!updated) return c.json({ success: false, error: "User changed. Please refresh." }, 409);

    await recordChange(c,"user",id,"edit",targetUser,{status});
    return c.json({ success: true, message: `User account status changed to ${status}` });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to change status" }, 500);
  }
});

// Seed or Reset Preset Demo Data
adminRouter.post("/seed", requireAdmin, async (c) => {
  try {
    const currentUser = c.get("user")!;
    if (currentUser.role !== "superadmin") {
      return c.json({ success: false, error: "Only superadmin can seed or reset demo data" }, 403);
    }

    const db = getDb(c.env.DB);
    const body = await c.req.json().catch(() => ({}));
    const overwrite = Boolean(body.overwrite);
    const { seedPresetData } = await import("../db/seed");
    const summary = await seedPresetData(db, overwrite, c.env.DB);
    return c.json({
      success: true,
      message: "Preset demo data seeded successfully into D1 database",
      data: summary,
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to seed preset data" }, 500);
  }
});

// Delete User (Only allowed for banned users or non-superadmin users)
adminRouter.delete("/users/:id", async (c) => {
  try {
    const currentUser = c.get("user")!;
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid user ID" }, 400);
    }
    if (id === currentUser.id) {
      return c.json({ success: false, error: "Cannot delete your own account" }, 400);
    }
    const targetUser = await db.query.users.findFirst({
      where: eq(schema.users.id, id),
    });
    if (!targetUser) {
      return c.json({ success: false, error: "User not found" }, 404);
    }
    if (targetUser.role === "superadmin") {
      return c.json({ success: false, error: "Cannot delete superadmin account" }, 403);
    }
    if (targetUser.role === "admin" && currentUser.role !== "superadmin") {
      return c.json({ success: false, error: "Only superadmin can delete admin accounts" }, 403);
    }

    const [removed] = await db.delete(schema.users).where(sameAccount(targetUser)).returning({ id: schema.users.id });
    if (!removed) return c.json({ success: false, error: "User changed. Please refresh." }, 409);
    await recordChange(c,"user",id,"remove",targetUser,{status:null,role:null});
    return c.json({ success: true, message: `用户 ${targetUser.username} 已成功删除` });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to delete user" }, 500);
  }
});

adminRouter.route("/ai", writingRouter);
adminRouter.route("/workbench", workbenchRouter);
adminRouter.route("/editor", editorRouter);
adminRouter.route("/editions", editions);

import { contentWindow } from "../core/content-window";
import { fitsContentRow, tooLarge } from "../../../shared/content-size";
import { albumPreviews } from "../core/thumbnails";
import { validFocus } from "../../../shared/cover-focus";
import { Hono } from "hono";
import { eq, desc, and, sql } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { positiveId } from "../core/positive-id";
import { accessPasswordLimit, isAccessMode, validAccessPassword, validPointCost } from "../../../shared/content-access";
import { requireAuth, requireAdmin, requireEditor } from "../core/middleware";
import { contentInteraction } from "../core/interaction";
import { initialDiscussion, validPolicy } from "../core/initial-discussion";
import { signAlbumGrant, verifyAlbumGrant } from "../core/auth";
import type { AlbumIndexDto, AlbumDetailDto, AlbumPhotoDto } from "../types/dto";

export const albumsRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

// Public links historically resolve slugs first, including numeric slugs.
// Operations with a database ID must never fall through to another album.
async function resolveAlbum(db: ReturnType<typeof getDb>, key: string, byId: boolean) {
  if (!byId) {
    const match = await db.query.albums.findFirst({ where: eq(schema.albums.slug, key) });
    if (match) return match;
  }
  const id = positiveId(key);
  return id ? db.query.albums.findFirst({ where: eq(schema.albums.id, id) }) : undefined;
}

function albumTags(raw: unknown): string[] {
  try {
    const tags = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(tags)) return [];
    return [...new Set(tags.filter((tag): tag is string => typeof tag === "string").map(tag => tag.trim()).filter(Boolean))];
  } catch {
    return [];
  }
}

/** Only read after access is granted. Every unlock route returns the same metadata. */
async function readAlbumPhotos(env: Env, db: ReturnType<typeof getDb>, album: typeof schema.albums.$inferSelect): Promise<AlbumPhotoDto[]> {
  const rows = await db.query.albumPhotos.findMany({
    where: eq(schema.albumPhotos.albumId, album.id),
    orderBy: [schema.albumPhotos.sortOrder, schema.albumPhotos.id],
  });
  const previews = await albumPreviews(env, rows.map(p => p.url));
  return rows.map((p,i) => ({
    id: p.id, src: p.url, url: p.url, thumbnail: previews[i],
    alt: p.alt || p.title || album.title,
    title: p.title || "", description: p.description || "",
    tags: albumTags(p.tags), sortOrder: p.sortOrder,
  }));
}

function extractAlbumGrant(c: any, albumId: number): string | undefined {
  const headerGrant = c.req.header("X-Album-Grant");
  if (headerGrant) return headerGrant;

  const cookieHeader = c.req.header("Cookie") || "";
  const matchMap = cookieHeader.match(/shirine_album_grants=([^;]+)/);
  if (matchMap) {
    try {
      const parsed = JSON.parse(decodeURIComponent(matchMap[1]));
      if (parsed && typeof parsed === "object" && parsed[albumId.toString()]) {
        return parsed[albumId.toString()];
      }
    } catch {}
  }

  const matchSingle = cookieHeader.match(new RegExp(`shirine_album_grant_${albumId}=([^;]+)`));
  if (matchSingle) return matchSingle[1];

  return undefined;
}

// Every entry point applies all configured access requirements.
export async function albumAccess(c: any, album: typeof schema.albums.$inferSelect, unlockedIds?: Set<number>, passwordVerified = false) {
  const user = c.get("user");
  const privileged = user && (user.role === "admin" || user.role === "superadmin" || user.id === album.uid);
  const hasPassword = album.permissionType === "password" || album.encrypted === 1 || Boolean(album.password);
  // A password grant expires separately from the account's permanent purchase.
  let isPurchased = false;
  if (album.permissionType === "points_required" && user && !privileged) {
    isPurchased = unlockedIds ? unlockedIds.has(album.id) : Boolean(await getDb(c.env.DB).query.albumUnlocks.findFirst({
      where: and(eq(schema.albumUnlocks.userId, user.id), eq(schema.albumUnlocks.albumId, album.id)),
    }));
  }
  let lockReason = "";
  if (!privileged) {
    if (hasPassword && !passwordVerified) {
      const grant = extractAlbumGrant(c, album.id);
      if (!grant || !await verifyAlbumGrant(grant, album.id, album.passwordVersion ?? 1, user?.id ?? null, c.env.JWT_SECRET)) {
        lockReason = "password_required";
      }
    }
    if (!lockReason && ["login_required", "points_required"].includes(album.permissionType) && !user) {
      lockReason = "login_required";
    }
    if (!lockReason && album.permissionType === "points_required" && !isPurchased) {
      lockReason = "points_required";
    }
  }
  return { hasPassword, isPurchased, isUnlocked: !lockReason, lockReason };
}

// List albums
albumsRouter.get("/", async (c) => {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    const isAdmin = user && (user.role === "superadmin" || user.role === "admin");

    const where = isAdmin && c.req.query("public")!=="1" ? undefined : and(eq(schema.albums.draft,0),eq(schema.albums.hidden,0));
    const orderBy = [desc(schema.albums.createdAt),desc(schema.albums.id)];
    const {offset,limit,nextOffset} = await contentWindow(db,schema.albums,where,orderBy,c.req.query("offset"));
    const allAlbums = limit ? await db.query.albums.findMany({where,orderBy,limit,offset}) : [];

    if (allAlbums.length === 0) {
      return c.json({ success: true, data: [] });
    }

    // A single parameter scopes purchases and counts to this page, including windows over 100 IDs.
    const pageIds = JSON.stringify(allAlbums.map(album => album.id));
    let unlockedAlbumIds = new Set<number>();
    if (user && allAlbums.some(album => album.permissionType === "points_required")) {
      const userUnlocks = await db.query.albumUnlocks.findMany({
        columns: { albumId: true },
        where: and(eq(schema.albumUnlocks.userId, user.id),
          sql`${schema.albumUnlocks.albumId} IN (SELECT value FROM json_each(${pageIds}))`),
      });
      unlockedAlbumIds = new Set(userUnlocks.map((u) => u.albumId));
    }

    const photoCountRows = await db
      .select({ albumId: schema.albumPhotos.albumId, count: sql<number>`count(*)` })
      .from(schema.albumPhotos)
      .where(sql`${schema.albumPhotos.albumId} IN (SELECT value FROM json_each(${pageIds}))`)
      .groupBy(schema.albumPhotos.albumId);

    const countMap = new Map<number, number>();
    for (const row of photoCountRows) {
      countMap.set(row.albumId, row.count);
    }

    const covers = await albumPreviews(c.env, allAlbums.map(a => a.cover));
    const albumsWithPerms: AlbumIndexDto[] = await Promise.all(
      allAlbums.map(async (album, i) => {
        const { hasPassword, isPurchased, isUnlocked } = await albumAccess(c, album, unlockedAlbumIds);

        const photoCount = countMap.get(album.id) ?? 0;

        return {
          id: album.id,
          slug: album.slug,
          title: album.title,
          description: album.description,
          cover: album.cover,
          coverThumbnail: covers[i],
          coverFocus: album.coverFocus,
          photoCount,
          count: photoCount, // legacy alias
          permissionType: album.permissionType as any,
          requiredPoints: album.requiredPoints,
          isUnlocked,
          isPurchased,
          protected: album.permissionType !== "public" || hasPassword,
          requiresPassword: hasPassword,
          passwordHint: album.passwordHint || undefined,
          draft: album.draft === 1,
          hidden: album.hidden === 1,
          layout: (album.layout as "grid" | "masonry") || "masonry",
          columns: album.columns || 3,
          tags: albumTags(album.tags),
          date: album.createdAt ? new Date(album.createdAt).toISOString().slice(0, 10) : "",
          createdAt: album.createdAt,
          updatedAt: album.updatedAt,
        };
      })
    );

    return c.json({ success: true, data: albumsWithPerms, nextOffset });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to fetch albums" }, 500);
  }
});

// Album detail & photos
albumsRouter.get("/:id", async (c) => {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    const idParam = c.req.param("id");
    const isAdmin = user && (user.role === "superadmin" || user.role === "admin");

    const album = await resolveAlbum(db, idParam, c.req.query("by") === "id");

    if (!album) {
      return c.json({ success: false, error: "Album not found" }, 404);
    }

    // Check draft: non-admins cannot access draft albums (#18)
    if (album.draft === 1 && !isAdmin) {
      return c.json({ success: false, error: "Album not published" }, 404);
    }
    if (album.hidden || album.draft) c.header("X-Robots-Tag", "noindex");

    const { hasPassword, isPurchased, isUnlocked, lockReason } = await albumAccess(c, album);

    // Get current user points if logged in
    let userPoints = 0;
    if (user) {
      const u = await db.query.users.findFirst({
        where: eq(schema.users.id, user.id),
        columns: { points: true },
      });
      userPoints = u?.points ?? 0;
    }

    const [photos, interaction] = await Promise.all([
      isUnlocked ? readAlbumPhotos(c.env, db, album) : [],
      isUnlocked ? contentInteraction(c, "album:" + album.id) : undefined,
    ]);

    const totalPhotoCount = isUnlocked ? photos.length : (await c.env.DB.prepare(
      "SELECT COUNT(*) as total FROM album_photos WHERE album_id = ?"
    ).bind(album.id).first<{ total: number }>())?.total ?? 0;

    const albumDetail: AlbumDetailDto = {
      interaction,
      id: album.id,
      slug: album.slug,
      title: album.title,
      description: album.description,
      cover: album.cover,
      coverFocus: album.coverFocus,
      layout: (album.layout as "grid" | "masonry") || "masonry",
      columns: album.columns || 3,
      photoCount: totalPhotoCount,
      count: totalPhotoCount,
      permissionType: album.permissionType as any,
      requiredPoints: album.requiredPoints,
      isUnlocked,
      isPurchased,
      isAuthenticated: Boolean(user),
      protected: album.permissionType !== "public" || hasPassword,
      requiresPassword: hasPassword,
      passwordHint: album.passwordHint || undefined,
      draft: album.draft === 1,
      hidden: album.hidden === 1,
      lockReason,
      userPoints,
      tags: albumTags(album.tags),
      photos,
      date: album.createdAt ? new Date(album.createdAt).toISOString().slice(0, 10) : "",
      createdAt: album.createdAt,
      updatedAt: album.updatedAt,
    };

    return c.json({
      success: true,
      data: albumDetail,
      album: albumDetail, // Backward compatibility alias (#13)
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to fetch album" }, 500);
  }
});

// Unlock Album with points (Atomic transaction)
albumsRouter.post("/:id/unlock", requireAuth, async (c) => {
  try {
    const user = c.get("user")!;
    const db = getDb(c.env.DB);
    const idParam = c.req.param("id") || "";
    const album = await resolveAlbum(db, idParam, c.req.query("by") === "id");
    if (!album) {
      return c.json({ success: false, error: "Album not found" }, 404);
    }

    const isAdmin = user.role === "superadmin" || user.role === "admin";
    // Refuse unlocking draft albums (#19)
    if (album.draft === 1 && !isAdmin) {
      return c.json({ success: false, error: "Cannot unlock unpublished draft album" }, 403);
    }

    if (album.permissionType !== "points_required") {
      return c.json({ success: false, error: "This album does not require points to unlock" }, 400);
    }

    const access = await albumAccess(c, album);
    if (access.lockReason === "password_required") {
      return c.json({ success: false, isUnlocked: false, lockReason: access.lockReason, error: "Verify the album password before unlocking" }, 403);
    }
    // Reuse the permission check for staff, the author and returning readers.
    if (access.isUnlocked) {
      return c.json({
        success: true, isUnlocked: true,
        message: isAdmin || user.id === album.uid ? "Album unlocked (privileged access)" : "Album already unlocked",
        photos: await readAlbumPhotos(c.env, db, album),
      });
    }

    // Free album unlock
    if (album.requiredPoints <= 0) {
      await db.insert(schema.albumUnlocks).values({
        userId: user.id,
        albumId: album.id,
        pointsSpent: 0,
      }).onConflictDoNothing();

      return c.json({
        success: true, isUnlocked: true, message: "Album unlocked",
        photos: await readAlbumPhotos(c.env, db, album),
      });
    }

    // Insert the unlock, deduct points and record the purchase in one D1 batch.
    const idempotencyKey = `album_unlock_${user.id}_${album.id}`;
    const stmtUnlock = c.env.DB.prepare(
      "INSERT INTO album_unlocks (user_id, album_id, points_spent, created_at) SELECT ?, ?, ?, unixepoch() FROM users WHERE id = ? AND points >= ?"
    ).bind(user.id, album.id, album.requiredPoints, user.id, album.requiredPoints);

    const stmtDeduct = c.env.DB.prepare(
      "UPDATE users SET points = points - ?, updated_at = unixepoch() WHERE id = ? AND points >= ? AND EXISTS (SELECT 1 FROM album_unlocks WHERE user_id = ? AND album_id = ?)"
    ).bind(album.requiredPoints, user.id, album.requiredPoints, user.id, album.id);

    const stmtLedger = c.env.DB.prepare(
      "INSERT INTO point_transactions (user_id, type, amount, balance_after, target_id, idempotency_key, description, created_at) SELECT ?, 'album_unlock', -?, points, ?, ?, ?, unixepoch() FROM users WHERE id = ? AND EXISTS (SELECT 1 FROM album_unlocks WHERE user_id = ? AND album_id = ?)"
    ).bind(user.id, album.requiredPoints, album.id, idempotencyKey, `Unlock album: ${album.title}`, user.id, user.id, album.id);

    let batchResults;
    try {
      batchResults = await c.env.DB.batch([stmtUnlock, stmtDeduct, stmtLedger]);
    } catch (err: any) {
      // V10-P0-21: Re-query albumUnlocks to confirm whether it was actually already unlocked
      const existingUnlockAfterError = await db.query.albumUnlocks.findFirst({
        where: and(
          eq(schema.albumUnlocks.userId, user.id),
          eq(schema.albumUnlocks.albumId, album.id)
        ),
      });
      if (existingUnlockAfterError) {
        return c.json({
          success: true, isUnlocked: true, message: "Album already unlocked",
          photos: await readAlbumPhotos(c.env, db, album),
        });
      }
      throw err;
    }

    const unlockChanges = batchResults[0]?.meta?.changes ?? 0;
    const deductChanges = batchResults[1]?.meta?.changes ?? 0;

    if (unlockChanges === 0 || deductChanges === 0) {
      if (unlockChanges > 0 && deductChanges === 0) {
        await c.env.DB.prepare("DELETE FROM album_unlocks WHERE user_id = ? AND album_id = ?").bind(user.id, album.id).run();
      }
      const currentUser = await db.query.users.findFirst({ where: eq(schema.users.id, user.id) });
      const currentPoints = currentUser?.points ?? 0;
      return c.json(
        {
          success: false,
          error: `Insufficient points. You need ${album.requiredPoints} points, but have ${currentPoints}. Check in daily to earn more!`,
          requiredPoints: album.requiredPoints,
          userPoints: currentPoints,
        },
        400
      );
    }

    const updatedUser = await db.query.users.findFirst({ where: eq(schema.users.id, user.id) });

    return c.json({
      success: true, isUnlocked: true,
      message: `Successfully unlocked album! Spent ${album.requiredPoints} points.`,
      remainingPoints: updatedUser?.points ?? 0,
      photos: await readAlbumPhotos(c.env, db, album),
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to unlock album" }, 500);
  }
});

// Verify Album Password and issue short-lived password grant
albumsRouter.post("/:id/password/verify", async (c) => {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    const idParam = c.req.param("id") || "0";
    const album = await resolveAlbum(db, idParam, c.req.query("by") === "id");
    if (!album) return c.json({ success: false, error: "Album not found" }, 404);

    const isAdmin = user && (user.role === "superadmin" || user.role === "admin");
    if (album.draft === 1 && !isAdmin) {
      return c.json({ success: false, error: "Album not published" }, 404);
    }

    const hasPassword =
      album.permissionType === "password" ||
      album.encrypted === 1 ||
      Boolean(album.password && album.password.length > 0);

    if (!hasPassword) {
      const access = await albumAccess(c, album);
      if (!access.isUnlocked) return c.json({ success: false, isUnlocked: false, lockReason: access.lockReason, photos: [], error: "Album access requirements not met" }, 403);
      return c.json({
        success: true,
        message: "This album does not require a password",
        isUnlocked: true,
        photos: await readAlbumPhotos(c.env, db, album),
      });
    }

    const body = await c.req.json();
    const { password } = body;
    if (!password || typeof password !== "string" || password.length > accessPasswordLimit) {
      return c.json({ success: false, error: "密码格式不正确" }, 400);
    }
    if (password !== album.password) {
      return c.json({ success: false, code: "INVALID_PASSWORD", error: "密码错误，请重新输入" }, 401);
    }

    const grant = await signAlbumGrant(
      album.id,
      album.passwordVersion ?? 1,
      user ? user.id : null,
      c.env.JWT_SECRET
    );

    let isLoopback = false;
    try {
      const url = new URL(c.req.url);
      isLoopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1";
    } catch {}
    const secureFlag = isLoopback ? "" : "; Secure";

    c.header(
      "Set-Cookie",
      `shirine_album_grant_${album.id}=${grant}; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200${secureFlag}`
    );

    const access = await albumAccess(c, album, undefined, true);
    if (!access.isUnlocked) {
      return c.json({ success: true, message: "密码验证成功，请继续满足相册访问条件", isUnlocked: false, lockReason: access.lockReason, grant, photos: [] });
    }

    return c.json({
      success: true,
      message: "相册解锁成功",
      isUnlocked: true,
      grant,
      photos: await readAlbumPhotos(c.env, db, album),
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Password verification failed" }, 500);
  }
});

function albumConflict(err: unknown): string | undefined {
  const cause = err instanceof Error ? err.message : "";
  if (cause.includes("UNIQUE constraint failed: albums.slug")) return "该相册别名已被使用，请更换别名";
  if (cause.includes("UNIQUE constraint failed: album_photos.")) return "同一相册中有重复的照片地址";
}

// Admin: Create Album (with transactional photos support #17)
albumsRouter.post("/", requireEditor, async (c) => {
  try {
    const user = c.get("user")!;
    const db = getDb(c.env.DB);
    const body = await c.req.json();
    const {
      title,
      slug,
      description = "",
      cover = "",
      layout = "masonry",
      columns = 3,
      permissionType = "public",
      requiredPoints = 0,
      password = "",
      passwordHint = "",
      draft = false,
      hidden = false,
      photos = [],
      commentPolicy,
    } = body;

    if (![draft, hidden].every(value => typeof value === "boolean" || value === 0 || value === 1)) {
      return c.json({ success: false, error: "相册发布状态无效" }, 400);
    }
    if (commentPolicy !== undefined && !validPolicy(commentPolicy)) {
      return c.json({ success: false, error: "评论权限无效" }, 400);
    }
    if (!isAccessMode(permissionType)) {
      return c.json({ success: false, error: "相册权限类型无效" }, 400);
    }
    if (!validPointCost(requiredPoints)) {
      return c.json({ success: false, error: "解锁积分必须是非负整数" }, 400);
    }
    if (!validAccessPassword(password)) {
      return c.json({ success: false, error: `相册访问密码必须是最多 ${accessPasswordLimit} 个字符的文本` }, 400);
    }
    if (permissionType === "password" && !password.trim()) {
      return c.json({ success: false, error: "请先设置相册访问密码" }, 400);
    }
    if (!title || typeof title !== "string" || !title.trim()) {
      return c.json({ success: false, error: "Title is required" }, 400);
    }

    const hasPassword = Boolean(
      permissionType === "password" || (password && password.trim().length > 0)
    );

    if ("coverFocus" in body && !validFocus(body.coverFocus)) return c.json({ success: false, error: "封面焦点无效" }, 400);
    const valuesToInsert = {
      title: title.trim(),
      slug: slug?.trim() || null,
      description: description?.trim() || "",
      cover: cover?.trim() || "",
      coverFocus: cover?.trim() ? body.coverFocus || "" : "",
      layout: layout === "grid" ? "grid" : "masonry",
      columns: Math.max(2, Math.min(4, Number(columns) || 3)),
      tags: JSON.stringify(albumTags(body.tags)),
      permissionType: permissionType === "public" && hasPassword ? "password" : permissionType,
      requiredPoints: Number(requiredPoints),
      encrypted: hasPassword ? 1 : 0,
      password: password ? password.trim() : "",
      passwordHint: hasPassword && typeof passwordHint === "string" ? passwordHint.trim() : "",
      passwordVersion: 1,
      draft: draft ? 1 : 0,
      hidden: hidden ? 1 : 0,
      uid: user.id,
    };

    if (!fitsContentRow(valuesToInsert) || (Array.isArray(photos) && photos.some(p=>!fitsContentRow({p})))) return c.json(tooLarge,413);
    const createAlbum = async () => {
      const insert = db.insert(schema.albums).values(valuesToInsert).toSQL();
      const statements = [c.env.DB.prepare(insert.sql).bind(...insert.params)];
      if (commentPolicy !== undefined) {
        statements.push(initialDiscussion(c.env.DB, "album", commentPolicy));
      }
      for (const [i, p] of (Array.isArray(photos) ? photos : []).entries()) {
        const photoUrl = typeof p === "string" ? p : p?.src || p?.url;
        if (typeof photoUrl !== "string" || !photoUrl.trim()) continue;
        const photo = db.insert(schema.albumPhotos).values({
          // D1 executes the batch atomically: no other album can be inserted
          // between the parent insert and these photo inserts.
          albumId: sql`(SELECT max(id) FROM albums)`,
          url: photoUrl.trim(),
          alt: typeof p === "object" ? String(p.alt || "") : "",
          title: typeof p === "object" ? String(p.title || "") : "",
          description: typeof p === "object" ? String(p.description || "") : "",
          tags: JSON.stringify(Array.isArray(p?.tags) ? p.tags : []),
          sortOrder: i,
        }).toSQL();
        statements.push(c.env.DB.prepare(photo.sql).bind(...photo.params));
      }
      const result = await c.env.DB.batch(statements);
      return db.query.albums.findFirst({ where: eq(schema.albums.id, result[0].meta.last_row_id) });
    };
    let newAlbum;
    try {
      newAlbum = await createAlbum();
    } catch (insertErr: any) {
      if (insertErr.message?.includes("CHECK constraint failed") && valuesToInsert.permissionType === "password") {
        valuesToInsert.permissionType = "public";
        valuesToInsert.encrypted = 1;
        newAlbum = await createAlbum();
      } else {
        throw insertErr;
      }
    }

    return c.json({
      success: true,
      data: { ...newAlbum, password: undefined },
      album: { ...newAlbum, password: undefined },
    });
  } catch (err: any) {
    const conflict = albumConflict(err);
    if (conflict) return c.json({ success: false, error: conflict }, 409);
    return c.json({ success: false, error: "Failed to create album" }, 500);
  }
});

// Admin: Update Album
albumsRouter.put("/:id", requireEditor, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid album ID" }, 400);
    }

    const existing = await db.query.albums.findFirst({
      where: eq(schema.albums.id, id),
    });
    if (!existing) {
      return c.json({ success: false, error: "Album not found" }, 404);
    }

    const body = await c.req.json();

    const updates: Partial<typeof schema.albums.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (body.title !== undefined) {
      if (typeof body.title !== "string" || !body.title.trim()) return c.json({ success: false, error: "请输入相册标题" }, 400);
      updates.title = body.title.trim();
    }
    if (body.slug !== undefined) updates.slug = body.slug?.trim() || null;
    if (body.description !== undefined) updates.description = body.description;
    if ("coverFocus" in body && !validFocus(body.coverFocus)) return c.json({ success: false, error: "封面焦点无效" }, 400);
    if (body.cover !== undefined) updates.cover = body.cover;
    if (body.coverFocus !== undefined || (body.cover !== undefined && body.cover !== existing.cover))
      updates.coverFocus = (updates.cover ?? existing.cover) ? body.coverFocus || "" : "";
    if (body.layout !== undefined) updates.layout = body.layout === "grid" ? "grid" : "masonry";
    if (body.columns !== undefined) updates.columns = Math.max(2, Math.min(4, Number(body.columns) || 3));
    if (Array.isArray(body.tags)) updates.tags = JSON.stringify(albumTags(body.tags));
    if (body.permissionType !== undefined) {
      if (!isAccessMode(body.permissionType)) {
        return c.json({ success: false, error: "相册权限类型无效" }, 400);
      }
      updates.permissionType = body.permissionType;
    }
    if (body.password !== undefined) {
      if (!validAccessPassword(body.password)) {
        return c.json({ success: false, error: `相册访问密码必须是最多 ${accessPasswordLimit} 个字符的文本` }, 400);
      }
      const trimmedPass = body.password.trim();
      if (trimmedPass !== existing.password) {
        updates.password = trimmedPass;
        updates.passwordVersion = (existing.passwordVersion || 1) + 1;
      }
      updates.encrypted = trimmedPass.length > 0 ? 1 : 0;
      if (trimmedPass.length > 0 && (updates.permissionType ?? existing.permissionType) === "public") {
        updates.permissionType = "password";
      }
      if (!trimmedPass) updates.passwordHint = "";
    }
    if (body.passwordHint !== undefined && (updates.password ?? existing.password)) {
      updates.passwordHint = typeof body.passwordHint === "string" ? body.passwordHint.trim() : "";
    }
    if (body.requiredPoints !== undefined) {
      if (!validPointCost(body.requiredPoints)) return c.json({ success: false, error: "解锁积分必须是非负整数" }, 400);
      updates.requiredPoints = Number(body.requiredPoints);
    }
    for (const field of ["draft", "hidden"] as const) {
      if (body[field] === undefined) continue;
      if (typeof body[field] !== "boolean" && body[field] !== 0 && body[field] !== 1) {
        return c.json({ success: false, error: "相册发布状态无效" }, 400);
      }
      updates[field] = body[field] ? 1 : 0;
    }
    if ((updates.permissionType ?? existing.permissionType) === "password" && !(updates.password ?? existing.password)) {
      return c.json({ success: false, error: "请先设置相册访问密码" }, 400);
    }

    if (!fitsContentRow({...existing,...updates}) || (Array.isArray(body.photos) && body.photos.some((p:unknown)=>!fitsContentRow({p}))))
      return c.json(tooLarge,413);
    // Replace metadata and photos in one transaction: a failed insert must
    // never erase the previous gallery or leave a partially saved album.
    const statements = () => {
      const queries: Array<{ toSQL(): { sql: string; params: unknown[] } }> = [
        db.update(schema.albums).set(updates).where(eq(schema.albums.id, id)),
      ];
      if (Array.isArray(body.photos)) {
        queries.push(db.delete(schema.albumPhotos).where(eq(schema.albumPhotos.albumId, id)));
        for (let i = 0; i < body.photos.length; i++) {
          const p = body.photos[i];
          const photoUrl = typeof p === "string" ? p : p?.src || p?.url;
          if (typeof photoUrl !== "string" || !photoUrl.trim()) throw new Error("Invalid photo URL");
          queries.push(db.insert(schema.albumPhotos).values({
            albumId: id, url: photoUrl.trim(),
            alt: typeof p === "object" ? String(p.alt || "") : "",
            title: typeof p === "object" ? String(p.title || "") : "",
            description: typeof p === "object" ? String(p.description || "") : "",
            tags: JSON.stringify(Array.isArray(p?.tags) ? p.tags : []),
            sortOrder: i,
          }));
        }
      }
      return queries.map(query => {
        const built = query.toSQL();
        return c.env.DB.prepare(built.sql).bind(...built.params);
      });
    };
    try {
      await c.env.DB.batch(statements());
    } catch (err: any) {
      if (err.message?.includes("CHECK constraint failed") && updates.permissionType === "password") {
        updates.permissionType = "public";
        updates.encrypted = 1;
        await c.env.DB.batch(statements());
      } else throw err;
    }
    const updated = await db.query.albums.findFirst({ where: eq(schema.albums.id, id) });

    return c.json({
      success: true,
      data: { ...updated, password: undefined },
      album: { ...updated, password: undefined },
    });
  } catch (err: any) {
    const conflict = albumConflict(err);
    if (conflict) return c.json({ success: false, error: conflict }, 409);
    return c.json({ success: false, error: "Failed to update album" }, 500);
  }
});

// Admin: Delete Album
albumsRouter.delete("/:id", requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid album ID" }, 400);
    }

    const existing = await db.query.albums.findFirst({
      where: eq(schema.albums.id, id),
    });
    if (!existing) {
      return c.json({ success: false, error: "Album not found" }, 404);
    }

    await db.delete(schema.albums).where(eq(schema.albums.id, id));
    return c.json({ success: true, message: "Album deleted successfully" });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to delete album" }, 500);
  }
});

// Admin: Add single photo to album (with album existence check #48)
albumsRouter.post("/:id/photos", requireEditor, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const albumId = positiveId(c.req.param("id"));
    if (albumId === null) {
      return c.json({ success: false, error: "Invalid album ID" }, 400);
    }

    const album = await db.query.albums.findFirst({
      where: eq(schema.albums.id, albumId),
    });
    if (!album) {
      return c.json({ success: false, error: "Album not found" }, 404);
    }

    const body = await c.req.json();
    const { url, src, title = "", description = "", alt = "", sortOrder = 0 } = body;
    const photoUrl = src || url;

    if (!photoUrl) {
      return c.json({ success: false, error: "Photo URL is required" }, 400);
    }

    if (!fitsContentRow(body)) return c.json(tooLarge,413);
    const inserted = await db
      .insert(schema.albumPhotos)
      .values({
        albumId,
        url: photoUrl.trim(),
        alt: alt?.trim() || title?.trim() || "",
        title: title?.trim() || "",
        description: description?.trim() || "",
        tags: JSON.stringify(Array.isArray(body.tags) ? body.tags : []),
        sortOrder: parseInt(sortOrder) || 0,
      })
      .returning();

    return c.json({ success: true, data: inserted[0], photo: inserted[0] });
  } catch (err: any) {
    const conflict = albumConflict(err);
    if (conflict) return c.json({ success: false, error: conflict }, 409);
    return c.json({ success: false, error: "Failed to add photo" }, 500);
  }
});

// Admin: Delete photo (with existence check #49)
albumsRouter.delete("/photos/:photoId", requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const photoId = positiveId(c.req.param("photoId"));
    if (photoId === null) {
      return c.json({ success: false, error: "Invalid photo ID" }, 400);
    }

    const existing = await db.query.albumPhotos.findFirst({
      where: eq(schema.albumPhotos.id, photoId),
    });
    if (!existing) {
      return c.json({ success: false, error: "Photo not found" }, 404);
    }

    await db.delete(schema.albumPhotos).where(eq(schema.albumPhotos.id, photoId));
    return c.json({ success: true, message: "Photo deleted successfully" });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to delete photo" }, 500);
  }
});

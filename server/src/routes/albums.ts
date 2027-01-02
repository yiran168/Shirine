import { live, moveToTrash } from "../core/content-lifecycle";
import { recordChange } from "../core/journal";
import { readerSummary } from "../../../shared/content-summary";
import { contentWindow } from "../core/content-window";
import { fitsContentRow, tooLarge } from "../../../shared/content-size";
import { albumPreviews } from "../core/thumbnails";
import { validFocus } from "../../../shared/cover-focus";
import { Hono, type Context } from "hono";
import { eq, desc, and, sql } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { positiveId } from "../core/positive-id";
import { accessPasswordLimit, isAccessMode, validAccessPassword, validPointCost } from "../../../shared/content-access";
import { matchReader, requireAuth, requireAdmin, requireEditor } from "../core/middleware";
import { contentInteraction } from "../core/interaction";
import { initialDiscussion, validPolicy } from "../core/initial-discussion";
import { albumAccess, purchasedIds } from "../core/content-access";
import { asReader } from "../core/reader-preview";
import { requiresPassword } from "../core/content-policy";
import { purchaseContent, changedPurchase, insufficientPoints } from "../core/content-purchase";
import { signAlbumGrant } from "../core/auth";
import type { AlbumIndexDto, AlbumDetailDto, AlbumPhotoDto } from "../types/dto";

export const albumsRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

// Public links historically resolve slugs first, including numeric slugs.
// Operations with a database ID must never fall through to another album.
async function resolveAlbum(db: ReturnType<typeof getDb>, key: string, byId: boolean) {
  if (!byId) {
    const match = await db.query.albums.findFirst({ where: and(eq(schema.albums.slug, key), live("album", schema.albums.id)) });
    if (match) return match;
  }
  const id = positiveId(key);
  return id ? db.query.albums.findFirst({ where: and(eq(schema.albums.id, id), live("album", schema.albums.id)) }) : undefined;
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

async function unlockedAlbum(c: Context<{ Bindings: Env; Variables: Variables }>, db: ReturnType<typeof getDb>, album: typeof schema.albums.$inferSelect) {
  const [photos, interaction] = await Promise.all([
    readAlbumPhotos(c.env, db, album),
    contentInteraction(c, "album:" + album.id),
  ]);
  return { photos, interaction, title: album.title, cover: album.cover, coverFocus: album.coverFocus };
}

// List albums
albumsRouter.get("/", async (c) => {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    const isAdmin = user && (user.role === "superadmin" || user.role === "admin");

    const where = isAdmin && c.req.query("public")!=="1" ? live("album", schema.albums.id) : and(eq(schema.albums.draft,0),eq(schema.albums.hidden,0));
    const orderBy = [desc(schema.albums.createdAt),desc(schema.albums.id)];
    const {offset,limit,nextOffset} = await contentWindow(db,schema.albums,where,orderBy,c.req.query("offset"));
    const allAlbums = limit ? await db.query.albums.findMany({where,orderBy,limit,offset}) : [];

    if (allAlbums.length === 0) {
      return c.json({ success: true, data: [] });
    }

    const unlockedAlbumIds = await purchasedIds(db, "album", user, allAlbums);
    const pageIds = JSON.stringify(allAlbums.map(album => album.id));
    const photoCountRows = await db
      .select({ albumId: schema.albumPhotos.albumId, count: sql<number>`count(*)` })
      .from(schema.albumPhotos)
      .where(sql`${schema.albumPhotos.albumId} IN (SELECT value FROM json_each(${pageIds}))`)
      .groupBy(schema.albumPhotos.albumId);

    const countMap = new Map<number, number>();
    for (const row of photoCountRows) {
      countMap.set(row.albumId, row.count);
    }

    // Only issue preview links after checking every condition, including
    // password grants on albums the viewer has already purchased.
    const access = await Promise.all(allAlbums.map(album => albumAccess(c, album, unlockedAlbumIds)));
    const covers = await albumPreviews(c.env, allAlbums.map((a, i) => access[i].isUnlocked ? a.cover : ""));
    const albumsWithPerms: AlbumIndexDto[] = allAlbums.map((album, i) => {
      const { hasPassword, isPurchased, isUnlocked } = access[i];
      const photoCount = countMap.get(album.id) ?? 0;

      return {
        id: album.id,
        slug: album.slug,
        title: album.title,
        description: isAdmin ? album.description : readerSummary(album.description || "", Boolean(user)),
        cover: isUnlocked ? album.cover : "",
        coverThumbnail: isUnlocked ? covers[i] : undefined,
        coverFocus: isUnlocked ? album.coverFocus : "",
        photoCount,
        count: photoCount, // legacy alias
        permissionType: album.permissionType,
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
    });

    return c.json({ success: true, data: albumsWithPerms, nextOffset });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to fetch albums" }, 500);
  }
});

// Album detail & photos
albumsRouter.get("/:id", matchReader, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const idParam = c.req.param("id");

    const album = await resolveAlbum(db, idParam, c.req.query("by") === "id");

    if (!album) {
      return c.json({ success: false, error: "Album not found" }, 404);
    }

    const preview=asReader(c,"album",album);
    if(preview===false)return c.json({success:false},403);
    const user=c.get("user");
    const isAdmin=user&&(user.role==="superadmin"||user.role==="admin");
    // Check draft: non-admins cannot access draft albums (#18)
    if (album.draft === 1 && !isAdmin) {
      return c.json({ success: false, error: "Album not published" }, 404);
    }
    if (album.hidden || album.draft) c.header("X-Robots-Tag", "noindex");

    const { hasPassword, isPurchased, isUnlocked, lockReason } = preview??await albumAccess(c, album);

    // Get current user points if logged in
    let userPoints = 0;
    if (user&&!preview) {
      const u = await db.query.users.findFirst({
        where: eq(schema.users.id, user.id),
        columns: { points: true },
      });
      userPoints = u?.points ?? 0;
    }

    const [photos, interaction] = await Promise.all([
      isUnlocked ? readAlbumPhotos(c.env, db, album) : [],
      !preview && isUnlocked ? contentInteraction(c, "album:" + album.id) : undefined,
    ]);

    const totalPhotoCount = isUnlocked ? photos.length : (await c.env.DB.prepare(
      "SELECT COUNT(*) as total FROM album_photos WHERE album_id = ?"
    ).bind(album.id).first<{ total: number }>())?.total ?? 0;

    const albumDetail: AlbumDetailDto = {
      interaction,
      id: album.id,
      slug: album.slug,
      title: album.title,
      description: isAdmin ? album.description : readerSummary(album.description || "", Boolean(user)),
      cover: isUnlocked ? album.cover : "",
      coverFocus: isUnlocked ? album.coverFocus : "",
      layout: (album.layout as "grid" | "masonry") || "masonry",
      columns: album.columns || 3,
      photoCount: totalPhotoCount,
      count: totalPhotoCount,
      permissionType: album.permissionType,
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
albumsRouter.post("/:id/unlock", requireAuth, matchReader, async (c) => {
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
      if (c.req.query("cost") !== undefined) return c.json(changedPurchase, 409);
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
        ...await unlockedAlbum(c, db, album),
      });
    }

    const purchase = await purchaseContent(c.env.DB, "album", album, user, c.req.query("cost"));
    if (purchase.state === "changed") return c.json(changedPurchase, 409);
    if (purchase.state === "insufficient") {
      return c.json(insufficientPoints(album.requiredPoints, purchase.balance), 400);
    }
    const spent = purchase.state === "bought" && album.requiredPoints > 0;
    const message = purchase.state === "existing" ? "Album already unlocked"
      : spent ? `Successfully unlocked album! Spent ${album.requiredPoints} points.` : "Album unlocked";
    return c.json({
      success: true, isUnlocked: true, message,
      ...(spent ? { remainingPoints: purchase.balance } : {}),
      ...await unlockedAlbum(c, db, album),
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to unlock album" }, 500);
  }
});

// Verify Album Password and issue short-lived password grant
albumsRouter.post("/:id/password/verify", matchReader, async (c) => {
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

    const hasPassword = requiresPassword(album);

    if (!hasPassword) {
      const access = await albumAccess(c, album);
      if (!access.isUnlocked) return c.json({ success: false, isUnlocked: false, lockReason: access.lockReason, photos: [], error: "Album access requirements not met" }, 403);
      return c.json({
        success: true,
        message: "This album does not require a password",
        isUnlocked: true,
        ...await unlockedAlbum(c, db, album),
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
      ...await unlockedAlbum(c, db, album),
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

// Use the same ordering, tag encoding and empty field defaults on create,
// replace, and history comparisons. Never journal a raw photo address.
function albumPhoto(value: unknown, sortOrder: number) {
  const fields = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const address = typeof value === "string" ? value : fields.src || fields.url;
  if (typeof address !== "string" || !address.trim()) return null;
  return {
    url: address.trim(), alt: String(fields.alt || ""), title: String(fields.title || ""),
    description: String(fields.description || ""),
    tags: JSON.stringify(Array.isArray(fields.tags) ? fields.tags : []), sortOrder,
  };
}
type PhotoValue = NonNullable<ReturnType<typeof albumPhoto>>;
function photoSnapshot(photos: {url: string; alt: string|null; title: string|null; description: string|null; tags: string|null}[]) {
  return JSON.stringify(photos.map(p => [p.url, p.alt || "", p.title || "", p.description || "", p.tags || "[]"]));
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
    const incoming = Array.isArray(photos) ? photos.map(albumPhoto).filter((p): p is PhotoValue => !!p) : [];
    const createAlbum = async () => {
      const insert = db.insert(schema.albums).values(valuesToInsert).toSQL();
      const statements = [c.env.DB.prepare(insert.sql).bind(...insert.params)];
      if (commentPolicy !== undefined) {
        statements.push(initialDiscussion(c.env.DB, "album", commentPolicy));
      }
      for (const fields of incoming) {
        const photo = db.insert(schema.albumPhotos).values({
          // D1 executes the batch atomically: no other album can be inserted
          // between the parent insert and these photo inserts.
          albumId: sql`(SELECT max(id) FROM albums)`,
          ...fields,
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

    if (newAlbum) await recordChange(c,"album",newAlbum.id,"create",{},
      {...newAlbum, photos: photoSnapshot(incoming)});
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
      where: and(eq(schema.albums.id, id), live("album", schema.albums.id)),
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
    const incoming: PhotoValue[] = [];
    if (Array.isArray(body.photos)) {
      for (const [i, value] of body.photos.entries()) {
        const row = albumPhoto(value, i);
        if (!row) return c.json({success:false,error:"Invalid photo URL"},400);
        incoming.push(row);
      }
    }
    const previous = Array.isArray(body.photos) ? await db.query.albumPhotos.findMany({
      where: eq(schema.albumPhotos.albumId, id),
      columns: {url:true,alt:true,title:true,description:true,tags:true},
      orderBy: [schema.albumPhotos.sortOrder, schema.albumPhotos.id],
    }) : undefined;
    // Replace metadata and photos in one transaction: a failed insert must
    // never erase the previous gallery or leave a partially saved album.
    const statements = () => {
      const queries: Array<{ toSQL(): { sql: string; params: unknown[] } }> = [
        db.update(schema.albums).set(updates).where(eq(schema.albums.id, id)),
      ];
      if (Array.isArray(body.photos)) {
        queries.push(db.delete(schema.albumPhotos).where(eq(schema.albumPhotos.albumId, id)));
        for (const fields of incoming) {
          queries.push(db.insert(schema.albumPhotos).values({albumId: id, ...fields}));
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
    await recordChange(c,"album",id,"edit",
      previous ? {...existing,photos:photoSnapshot(previous)} : existing,
      previous ? {...updates,photos:photoSnapshot(incoming)} : updates);
    const updated = await db.query.albums.findFirst({ where: and(eq(schema.albums.id, id), live("album", schema.albums.id)) });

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
      where: and(eq(schema.albums.id, id), live("album", schema.albums.id)),
    });
    if (!existing) {
      return c.json({ success: false, error: "Album not found" }, 404);
    }

    return await moveToTrash(c, "album", id, existing.draft);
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
      where: and(eq(schema.albums.id, albumId), live("album", schema.albums.id)),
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

    await recordChange(c,"album",albumId,"edit",{}, {photos:photoSnapshot(inserted)});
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
      where: and(eq(schema.albumPhotos.id, photoId),live("album",schema.albumPhotos.albumId)),
    });
    if (!existing) {
      return c.json({ success: false, error: "Photo not found" }, 404);
    }

    await db.delete(schema.albumPhotos).where(eq(schema.albumPhotos.id, photoId));
    await recordChange(c,"album",existing.albumId,"edit",{photos:photoSnapshot([existing])}, {photos:null});
    return c.json({ success: true, message: "Photo deleted successfully" });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to delete photo" }, 500);
  }
});

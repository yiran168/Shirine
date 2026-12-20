import type { Context } from "hono";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { and, eq, gt, or, sql } from "drizzle-orm";
import { verifyPostGrant, verifyAlbumGrant } from "./auth";
import { previewParent } from "./thumbnails";
import { verifyMediaSignature } from "./media-access";
import { mediaMatcher, objectCandidates } from "./media-matcher";
import { memberContent } from "../../../shared/member-content";
import { storageAdapter, parseStorageObjectKey, StorageError, StorageRangeError, mediaMimeType } from "./storage";

// Read complete candidate rows in bounded groups. A single article can be
// nearly 2 MB. Use an increasing primary key so deleting a previous match
// cannot shift a protected match past the next page. The budget is shared by
// all source tables. Any incomplete authorization fails before storage access.
function mediaScan() {
  let remaining = 36;
  return async function* scan<Key extends number | string, T>(
    load: (after: Key | undefined, limit: number) => PromiseLike<T[]>, keyOf: (row: T) => Key,
  ) {
    const limit = 10;
    let cursor: Key | undefined;
    for (;;) {
      if (!remaining--) throw new Error("Media scan needs more queries");
      const rows = await load(cursor, limit);
      yield* rows;
      if (rows.length < limit) break;
      const next = keyOf(rows[rows.length-1]);
      if (next === cursor) throw new Error("Stalled media scan");
      cursor = next;
    }
  };
}

/**
 * Handles /api/blob/* and /api/upload/blob/* requests with fail-closed security,
 * pre-R2 ACL checks, unattached asset gating, and reversible caching headers
 * (V10-P0-13, V10-P0-14, V10-P0-15, V10-P0-16, V10-P0-17).
 */
export async function handleBlobStream(
  c: Context<{ Bindings: Env; Variables: Variables }>,
  rawKey?: string
): Promise<Response> {
  try {
    const key = rawKey || c.req.path.replace(/^(?:\/api)?(?:\/upload)?\/blob\/?/, "");
    if (!key) {
      return c.text("Key is required", 400);
    }

    let decodedKey: string;
    try { decodedKey = decodeURIComponent(key); } catch { return c.text("Invalid media key",400); }
    if (!c.env.STORAGE && !decodedKey.startsWith("_storage/")) return c.text("Storage bucket not bound",404);

    // Reject browser hotlinks before any database or R2 access. A short-lived
    // signature limits replay of copied public links; protected media still
    // requires the live account/grant checks below on every request.
    if (c.req.header("Sec-Fetch-Site") === "cross-site") return c.text("Hotlink denied", 403);
    const currentUser = c.get("user");
    const adminPreview = currentUser?.role === "admin" || currentUser?.role === "superadmin";
    if (!adminPreview && !await verifyMediaSignature(decodedKey, new URL(c.req.url), c.env)) return c.text("Media link expired or invalid", 403);
    if (!c.env.DB) return c.text("Media authorization unavailable", 503);
    if (c.get("authBackendError")) return c.text("Media authorization backend unavailable",503);

    // Sign the preview itself, but authorize against its original. Do not let
    // posting a preview URL elsewhere make a protected image public.
    const objectKey = decodedKey;
    const parent = await previewParent(c.env, objectKey);
    if (!parent) return c.text("Object not found", 404);
    decodedKey = parent;

    // Admin sessions have already been checked against D1 by authMiddleware.
    // Media-library previews do not need to scan every post for every thumbnail.
    if (!adminPreview) {
      try {
        const referencesObject = await mediaMatcher(c.env, c.req.url);
        let isProtected = false;
        let hasPublicReference = false;
        const db = getDb(c.env.DB);
        const user = c.get("user");

        // A. Check ALL Album photos matching this asset key (V10-P0-13: no findFirst single-match race)
        // Resolve every unlock in the original query. Reusing a file in
        // multiple gated albums or posts must not issue one read per match.
        const viewerId=user?.id ?? null;
        const scan = mediaScan();
        const photoMatches = scan((after: number | undefined, limit) => db.select({id:schema.albumPhotos.id, url:schema.albumPhotos.url,album:{
            id:schema.albums.id,permissionType:schema.albums.permissionType,draft:schema.albums.draft,
            encrypted:schema.albums.encrypted,password:schema.albums.password,passwordVersion:schema.albums.passwordVersion,uid:schema.albums.uid,
          }, bought:sql<number>`EXISTS(SELECT 1 FROM album_unlocks a WHERE a.album_id=${schema.albums.id} AND a.user_id=${viewerId})`})
          .from(schema.albumPhotos)
          .innerJoin(schema.albums,eq(schema.albums.id,schema.albumPhotos.albumId))
          .where(and(objectCandidates(schema.albumPhotos.url, decodedKey),
            after === undefined ? undefined : gt(schema.albumPhotos.id, after)))
          .orderBy(schema.albumPhotos.id).limit(limit), row => row.id);

        for await (const {url,album,bought} of photoMatches) {
          if (!referencesObject(url, decodedKey)) continue;
          if (album) {
            const hasPassword = album.permissionType === "password" || album.encrypted === 1 || Boolean(album.password);
            if (album.draft === 1 || album.permissionType !== "public" || hasPassword) {
              isProtected = true;
              const isAuthor = Boolean(user && album.uid && user.id === album.uid);

              if (!isAuthor || album.draft === 1) {
                if (!user && (!hasPassword || album.permissionType === "login_required" || album.permissionType === "points_required")) {
                  return c.text("Unauthorized: Authentication required to access protected media", 401);
                }
                if (album.draft === 1) {
                  return c.text("Forbidden: Draft album media is unpublished", 403);
                }
                if (album.permissionType === "points_required") {
                  if (!user) return c.text("Authentication required", 401);
                  if (!bought) {
                    return c.text("Forbidden: Album must be unlocked before accessing media", 403);
                  }
                }
                if (hasPassword) {
                  const cookies = c.req.header("Cookie") || "";
                  let grant = c.req.header("X-Album-Grant") || cookies.match(new RegExp(`(?:^|;\\s*)shirine_album_grant_${album.id}=([^;]+)`))?.[1];
                  if (!grant) {
                    try { grant = JSON.parse(decodeURIComponent(cookies.match(/(?:^|;\s*)shirine_album_grants=([^;]+)/)?.[1] || "{}"))[album.id]; } catch {}
                  }
                  if (!grant || !await verifyAlbumGrant(grant, album.id, album.passwordVersion || 1, user?.id ?? null, c.env.JWT_SECRET)) return c.text("Album password verification required", 403);
                }
              }
            } else {
              hasPublicReference = true;
            }
          }
        }

        // B. Check ALL Posts referencing this asset key (V10-P0-16: Post media ACL)
        const postMatches = scan((after: number | undefined, limit) => db.query.posts.findMany({
          columns:{id:true,uid:true,permissionType:true,draft:true,image:true,content:true,encrypted:true,password:true,passwordVersion:true},
          extras:{bought:sql<number>`EXISTS(SELECT 1 FROM post_unlocks pu WHERE pu.post_id=${schema.posts.id} AND pu.user_id=${viewerId})`.as("bought")},
          where: and(or(
            objectCandidates(schema.posts.image, decodedKey),
            objectCandidates(schema.posts.content, decodedKey)
          ), after === undefined ? undefined : gt(schema.posts.id, after)),
          orderBy: schema.posts.id, limit,
        }), row => row.id);

        for await (const post of postMatches) {
          const isCover = referencesObject(post.image, decodedKey);
          if (!isCover && !referencesObject(post.content, decodedKey)) continue;
          if (!user && !isCover && !referencesObject(memberContent(post.content,false,false), decodedKey)) {
            return c.text("Authentication required for member-only media",401);
          }
          const hasPassword = post.permissionType === "password" || post.encrypted === 1 || Boolean(post.password && post.password.length > 0);
          const isPostProtected = post.draft === 1 || post.permissionType !== "public" || hasPassword;

          if (isPostProtected) {
            isProtected = true;
            const isAuthor = Boolean(user && post.uid && user.id === post.uid);

            if (!isAuthor || post.draft === 1) {
              if (post.draft === 1) {
                return c.text("Forbidden: Draft post media is unpublished", 403);
              }

              if (post.permissionType === "login_required" || post.permissionType === "points_required") {
                if (!user) {
                  return c.text("Unauthorized: Authentication required to access protected post media", 401);
                }
              }

              if (post.permissionType === "points_required") {
                if (!post.bought) {
                  return c.text("Forbidden: Post must be unlocked before accessing media", 403);
                }
              }

              if (hasPassword) {
                // Check password grant
                const cookieHeader = c.req.header("Cookie") || "";
                let grant = c.req.header("X-Post-Grant");
                if (!grant) {
                  const grantsMatch = cookieHeader.match(/shirine_post_grants=([^;]+)/);
                  if (grantsMatch) {
                    try {
                      const map = JSON.parse(decodeURIComponent(grantsMatch[1]));
                      grant = map?.[post.id];
                    } catch {}
                  }
                }
                if (!grant) {
                  const singleMatch = cookieHeader.match(new RegExp(`shirine_post_grant_${post.id}=([^;]+)`));
                  if (singleMatch) grant = singleMatch[1];
                }

                if (!grant) {
                  return c.text("Forbidden: Password verification required to access media", 403);
                }

                const valid = await verifyPostGrant(
                  grant,
                  post.id,
                  post.passwordVersion || 1,
                  user ? user.id : null,
                  c.env.JWT_SECRET
                );
                if (!valid) {
                  return c.text("Forbidden: Invalid or expired password grant", 403);
                }
              }
            }
          } else {
            hasPublicReference = true;
          }
        }

        // C. Check Custom Pages referencing this asset key (V10-P0-16)
        const pageMatches = scan((after: number | undefined, limit) => db.query.pages.findMany({
          columns:{id:true,content:true,draft:true},
          where: and(objectCandidates(schema.pages.content, decodedKey), after === undefined ? undefined : gt(schema.pages.id, after)),
          orderBy: schema.pages.id, limit,
        }), row => row.id);

        for await (const page of pageMatches) {
          if (!referencesObject(page.content, decodedKey)) continue;
          if (page.draft === 1) {
            return c.text("Forbidden: Draft page media is unpublished", 403);
          } else {
            hasPublicReference = true;
          }
        }

        // D. Check Moments referencing this asset key (V10-P0-16)
        const momentMatches = scan((after: number | undefined, limit) => db.query.moments.findMany({
          columns:{id:true,content:true,images:true,video:true,draft:true},
          where: and(or(
            objectCandidates(schema.moments.content, decodedKey),
            objectCandidates(schema.moments.images, decodedKey),
            objectCandidates(schema.moments.video, decodedKey)
          ), after === undefined ? undefined : gt(schema.moments.id, after)),
          orderBy: schema.moments.id, limit,
        }), row => row.id);

        for await (const moment of momentMatches) {
          if (!referencesObject(moment.content, decodedKey) && !referencesObject(moment.images, decodedKey) &&
              !referencesObject(moment.video, decodedKey)) continue;
          if (moment.draft === 1) {
            return c.text("Forbidden: Draft moment media is unpublished", 403);
          } else {
            hasPublicReference = true;
          }
        }

        // E. Check Site Configs, Friends, and User avatars for public references
        if (!hasPublicReference && !isProtected) {
          const covers = scan((after: number | undefined, limit) => db.query.albums.findMany({
            columns:{id:true,cover:true},
            where: and(objectCandidates(schema.albums.cover, decodedKey), eq(schema.albums.draft, 0),
              after === undefined ? undefined : gt(schema.albums.id, after)),
            orderBy: schema.albums.id, limit,
          }), row => row.id);
          for await (const album of covers) {
            if (referencesObject(album.cover, decodedKey)) { hasPublicReference = true; break; }
          }
        }
        if (!hasPublicReference && !isProtected) {
          const friendMatches = scan((after: number | undefined, limit) => db.query.friends.findMany({
            columns:{id:true,avatar:true},
            where: and(objectCandidates(schema.friends.avatar, decodedKey), eq(schema.friends.accepted, 1),
              after === undefined ? undefined : gt(schema.friends.id, after)),
            orderBy: schema.friends.id, limit,
          }), row => row.id);
          for await (const friend of friendMatches) {
            if (referencesObject(friend.avatar, decodedKey)) { hasPublicReference = true; break; }
          }
        }
        if (!hasPublicReference && !isProtected) {
          const userMatches = scan((after: number | undefined, limit) => db.query.users.findMany({
            columns:{id:true,avatar:true},
            where: and(objectCandidates(schema.users.avatar, decodedKey), after === undefined ? undefined : gt(schema.users.id, after)),
            orderBy: schema.users.id, limit,
          }), row => row.id);
          for await (const user of userMatches) {
            if (referencesObject(user.avatar, decodedKey)) { hasPublicReference = true; break; }
          }
        }
        if (!hasPublicReference && !isProtected) {
          const siteMatches = scan((after: string | undefined, limit) => db.query.siteConfigs.findMany({
            columns:{key:true,value:true},
            where: and(objectCandidates(schema.siteConfigs.value, decodedKey), after === undefined ? undefined : gt(schema.siteConfigs.key, after)),
            orderBy: schema.siteConfigs.key, limit,
          }), row => row.key);
          for await (const config of siteMatches) {
            if (referencesObject(config.value, decodedKey)) { hasPublicReference = true; break; }
          }
        }

        // F. Unattached / Unpublished Asset Gating (V10-P0-17)
        // If an asset is not associated with ANY published public content, it remains private_unattached.
        // Anonymous/regular visitors cannot access it until it is officially published.
        if (!isProtected && !hasPublicReference) {
          return c.text("Forbidden: Unattached or unpublished asset", 403);
        }
      } catch {
        // V10-P0-14 fail-closed: DB error during authorization MUST NOT leak file
        console.error("Blob authorization check failed with database error");
        return c.text("Media authorization backend unavailable", 503);
      }
    }

    // Fetch only after checking access. Forward one byte range, never client credentials.
    const destination = parseStorageObjectKey(objectKey);
    const { bucket } = await storageAdapter(c.env, destination.id);
    const requested = c.req.header("Range");
    const ranged = requested && !c.req.header("If-Range") && /^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/i.test(requested);
    const options = ranged ? {range:new Headers({Range: requested!})} : undefined;
    const object = await bucket.get(destination.key, options).catch(async (error: unknown) => {
      // R2's native API reports unsatisfiable byte ranges with code 10039.
      if (options && error instanceof Error && error.message.endsWith("(10039)") && destination.id === "r2") {
        const metadata = await c.env.STORAGE?.head(destination.key);
        throw new StorageRangeError(metadata ? `bytes */${metadata.size}` : null);
      }
      throw error;
    });
    if (!object) {
      return c.text("Object not found", 404);
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    if (object.httpEtag) headers.set("etag", object.httpEtag);
    headers.set("Accept-Ranges","bytes");
    const {range, size} = object;
    if (range && options) {
      const start = "suffix" in range ? Math.max(0,size-range.suffix) : range.offset ?? 0;
      const length = "suffix" in range ? size-start : Math.min(range.length ?? size, size-start);
      headers.set("Content-Range",`bytes ${start}-${start+length-1}/${size}`);
      headers.set("Content-Length",String(length));
    } else if (Number.isSafeInteger(size) && size >= 0) {
      headers.set("Content-Length",String(size));
    }
    headers.set("X-Content-Type-Options", "nosniff");

    let contentType = (headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!contentType || contentType === "application/octet-stream") {
      contentType = mediaMimeType(destination.key);
      headers.set("Content-Type",contentType);
    }
    // Existing buckets can hold arbitrary objects; never serve active documents or scripts inline.
    if (!/^(?:image\/(?:jpe?g|png|gif|webp|avif|bmp|x-icon)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+)$/.test(contentType)) {
      headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
      headers.set("Content-Type", "application/octet-stream");
      headers.set("Content-Disposition", "attachment");
    }

    // Recheck authorization after permission changes; never cache ACL responses at an edge.
    headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
    headers.set("Cross-Origin-Resource-Policy", "same-origin");

    return new Response(object.body, { status:range && options ? 206 : 200, headers });
  } catch (err: unknown) {
    if (err instanceof StorageRangeError) {
      const headers = new Headers({"Accept-Ranges":"bytes","Cache-Control":"private, no-store"});
      if (err.contentRange) headers.set("Content-Range",err.contentRange);
      return new Response(null,{status:416,headers});
    }
    if (err instanceof StorageError) return c.text("Media storage unavailable",err.status);
    return c.text("Error fetching file", 500);
  }
}

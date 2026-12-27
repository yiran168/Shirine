import type { Context } from "hono";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { and, eq, gt, or, sql } from "drizzle-orm";
import { previewParent } from "./thumbnails";
import { mediaMatcher, objectCandidates } from "./media-matcher";
import { memberContent } from "../../../shared/member-content";
import { albumAccess, extractPostGrant, resolvePostAccess } from "./content-access";
import { mediaSource } from "./content-lifecycle";
import { requiresPassword } from "./content-policy";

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

type MediaContext = Context<{ Bindings: Env; Variables: Variables }>;

/** A signature establishes which object was requested. Check current visibility
 * before streaming a byte or renewing a URL, including for a thumbnail. */
export async function mediaDenial(c: MediaContext, objectKey: string): Promise<Response | null> {
  if (!c.env.DB || c.get("authBackendError")) return c.text("Media authorization backend unavailable", 503);
  try {
    const parent = await previewParent(c.env, objectKey);
    if (!parent) return c.text("Object not found", 404);
    const user = c.get("user");
    if (user?.role === "admin" || user?.role === "superadmin") return null;
    return await checkReferences(c, parent);
  } catch {
    console.error("Blob authorization check failed with database error");
    return c.text("Media authorization backend unavailable", 503);
  }
}

async function checkReferences(c: MediaContext, decodedKey: string) {
  const referencesObject = await mediaMatcher(c.env, c.req.url);
  let authorizedReference = false;
  const db = getDb(c.env.DB);
  const user = c.get("user");
  const scan = mediaScan();
  const albums = schema.albums;
  const fields = {
    id: albums.id, permissionType: albums.permissionType, draft: albums.draft, uid: albums.uid,
    encrypted: albums.encrypted, password: albums.password, passwordVersion: albums.passwordVersion,
  };
  // A correlated expression in a single-table select can lose the outer
  // qualifier on "id". Join by the actual content id AND the current reader.
  const au = schema.albumUnlocks;
  const purchased = and(eq(au.albumId, albums.id), user ? eq(au.userId, user.id) : sql`0`);
  const bought = au.albumId;

  // A public reference cannot override restrictions on another album.
  // Both scans bring the purchase flag along to avoid one D1 query per match.
  const photos = schema.albumPhotos;
  const photoMatches = scan((after: number | undefined, limit) => db
    .select({ id: photos.id, url: photos.url, album: fields, bought })
    .from(photos).innerJoin(albums, eq(albums.id, photos.albumId)).leftJoin(au, purchased)
    .where(and(mediaSource("album",albums.id,albums.draft),objectCandidates(photos.url, decodedKey), after === undefined ? undefined : gt(photos.id, after)))
    .orderBy(photos.id).limit(limit), row => row.id);
  const coverMatches = scan((after: number | undefined, limit) => db
    .select({ id: albums.id, url: albums.cover, album: fields, bought })
    .from(albums).leftJoin(au, purchased)
    .where(and(mediaSource("album",albums.id,albums.draft),objectCandidates(albums.cover, decodedKey), after === undefined ? undefined : gt(albums.id, after)))
    .orderBy(albums.id).limit(limit), row => row.id);
  for (const matches of [photoMatches, coverMatches]) {
    for await (const row of matches) {
      if (!referencesObject(row.url, decodedKey)) continue;
      const { album } = row;
      const access = await albumAccess(c, album, new Set(row.bought === null ? [] : [row.bought]));
      if (!access.isUnlocked) {
        if (!user && (access.lockReason === "login_required" || album.permissionType === "login_required" ||
            album.permissionType === "points_required" || (album.draft && matches === photoMatches && !access.hasPassword))) {
          return c.text("Unauthorized: Authentication required to access protected media", 401);
        }
        if (album.draft) return c.text("Forbidden: Draft album media is unpublished", 403);
        if (access.lockReason === "points_required") return c.text("Forbidden: Album must be unlocked before accessing media", 403);
        return c.text("Album password verification required", 403);
      }
      authorizedReference = true;
    }
  }

  // Article covers and inline media use the same grants as article detail.
  const p = schema.posts;
  const pu = schema.postUnlocks;
  const postMatches = scan((after: number | undefined, limit) => db
    .select({
      id: p.id, uid: p.uid, permissionType: p.permissionType, draft: p.draft, image: p.image,
      content: p.content, encrypted: p.encrypted, password: p.password, passwordVersion: p.passwordVersion,
      bought: pu.postId,
    })
    .from(p).leftJoin(pu, and(eq(pu.postId, p.id), user ? eq(pu.userId, user.id) : sql`0`))
    .where(and(mediaSource("post",p.id,p.draft),or(objectCandidates(p.image, decodedKey), objectCandidates(p.content, decodedKey)),
      after === undefined ? undefined : gt(p.id, after)))
    .orderBy(p.id).limit(limit), row => row.id);

  for await (const post of postMatches) {
    const inBody = referencesObject(post.content, decodedKey);
    if (!inBody && !referencesObject(post.image, decodedKey)) continue;
    if (!user && inBody && !referencesObject(memberContent(post.content, false, false), decodedKey)) {
      return c.text("Authentication required for member-only media",401);
    }
    const grant = requiresPassword(post) ? extractPostGrant(c, post.id) : undefined;
    const access = await resolvePostAccess(post, user, grant, db, c.env.JWT_SECRET, new Set(post.bought === null ? [] : [post.bought]));
    if (!access.draftPassed) return c.text("Forbidden: Draft post media is unpublished", 403);
    if (!access.authPassed || (!user && !access.purchasePassed)) {
      return c.text("Unauthorized: Authentication required to access protected post media", 401);
    }
    if (!access.purchasePassed) return c.text("Forbidden: Post must be unlocked before accessing media", 403);
    if (!access.passwordPassed) return c.text(grant ? "Forbidden: Invalid or expired password grant" : "Forbidden: Password verification required to access media", 403);
    authorizedReference = true;
  }

  // Check Custom Pages referencing this asset key
  const pageMatches = scan((after: number | undefined, limit) => db.query.pages.findMany({
    columns:{id:true,content:true,draft:true},
    where: and(mediaSource("page",schema.pages.id,schema.pages.draft),objectCandidates(schema.pages.content, decodedKey), after === undefined ? undefined : gt(schema.pages.id, after)),
    orderBy: schema.pages.id, limit,
  }), row => row.id);

  for await (const page of pageMatches) {
    if (!referencesObject(page.content, decodedKey)) continue;
    if (!user && !referencesObject(memberContent(page.content,false,false),decodedKey))
      return c.text("Authentication required for member-only media",401);
    if (page.draft === 1) {
      return c.text("Forbidden: Draft page media is unpublished", 403);
    } else {
      authorizedReference = true;
    }
  }

  // Check Moments referencing this asset key
  const momentMatches = scan((after: number | undefined, limit) => db.query.moments.findMany({
    columns:{id:true,content:true,images:true,video:true,draft:true},
    where: and(mediaSource("moment",schema.moments.id,schema.moments.draft),or(
      objectCandidates(schema.moments.content, decodedKey),
      objectCandidates(schema.moments.images, decodedKey),
      objectCandidates(schema.moments.video, decodedKey)
    ), after === undefined ? undefined : gt(schema.moments.id, after)),
    orderBy: schema.moments.id, limit,
  }), row => row.id);

  for await (const moment of momentMatches) {
    const inBody = referencesObject(moment.content, decodedKey);
    if (!inBody && !referencesObject(moment.images, decodedKey) && !referencesObject(moment.video, decodedKey)) continue;
    if (!user && inBody && !referencesObject(memberContent(moment.content, false, false), decodedKey))
      return c.text("Authentication required for member-only media",401);
    if (moment.draft === 1) {
      return c.text("Forbidden: Draft moment media is unpublished", 403);
    } else {
      authorizedReference = true;
    }
  }

  // Check Site Configs, Friends, and User avatars for public references
  if (!authorizedReference) {
    const friendMatches = scan((after: number | undefined, limit) => db.query.friends.findMany({
      columns:{id:true,avatar:true},
      where: and(objectCandidates(schema.friends.avatar, decodedKey), eq(schema.friends.accepted, 1),
        after === undefined ? undefined : gt(schema.friends.id, after)),
      orderBy: schema.friends.id, limit,
    }), row => row.id);
    for await (const friend of friendMatches) {
      if (referencesObject(friend.avatar, decodedKey)) { authorizedReference = true; break; }
    }
  }
  if (!authorizedReference) {
    const userMatches = scan((after: number | undefined, limit) => db.query.users.findMany({
      columns:{id:true,avatar:true},
      where: and(objectCandidates(schema.users.avatar, decodedKey), after === undefined ? undefined : gt(schema.users.id, after)),
      orderBy: schema.users.id, limit,
    }), row => row.id);
    for await (const user of userMatches) {
      if (referencesObject(user.avatar, decodedKey)) { authorizedReference = true; break; }
    }
  }
  if (!authorizedReference) {
    const siteMatches = scan((after: string | undefined, limit) => db.query.siteConfigs.findMany({
      columns:{key:true,value:true},
      where: and(objectCandidates(schema.siteConfigs.value, decodedKey), after === undefined ? undefined : gt(schema.siteConfigs.key, after)),
      orderBy: schema.siteConfigs.key, limit,
    }), row => row.key);
    for await (const config of siteMatches) {
      if (referencesObject(config.value, decodedKey)) { authorizedReference = true; break; }
    }
  }
  return authorizedReference ? null : c.text("Forbidden: Unattached or unpublished asset", 403);
}

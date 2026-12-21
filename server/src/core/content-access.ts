import type { Context } from "hono";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import type { Env, Variables } from "../types";
import { positiveId } from "./positive-id";
import { verifyAlbumGrant, verifyPostGrant } from "./auth";

type AccessContext = Context<{ Bindings: Env; Variables: Variables }>;

// Detail, list and discussion endpoints must apply the same access requirements.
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

export function postRequiresPassword(post: AccessPost) {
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

export function readPostGrants(cookie: string): Record<string, string> {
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

export function extractPostGrant(c: AccessContext, postId: number, knownGrants?: Record<string, string>): string | undefined {
  const headerGrant = c.req.header("X-Post-Grant");
  if (headerGrant) return headerGrant;

  const cookieHeader = c.req.header("Cookie") || "";
  const saved = (knownGrants ?? readPostGrants(cookieHeader))[postId];
  if (saved) return saved;

  // 2. Legacy fallback: shirine_post_grant_<id>=<grant>
  const matchSingle = cookieHeader.match(new RegExp(`(?:^|;\\s*)shirine_post_grant_${postId}=([^;]+)`));
  if (matchSingle) return matchSingle[1];

  return undefined;
}

function extractAlbumGrant(c: AccessContext, albumId: number): string | undefined {
  const headerGrant = c.req.header("X-Album-Grant");
  if (headerGrant) return headerGrant;

  const cookieHeader = c.req.header("Cookie") || "";
  // Current grants are per album. Legacy installations used a single map.
  const current = cookieHeader.match(new RegExp(`(?:^|;\\s*)shirine_album_grant_${albumId}=([^;]+)`));
  if (current) return current[1];
  const matchMap = cookieHeader.match(/(?:^|;\s*)shirine_album_grants=([^;]+)/);
  if (matchMap) {
    try {
      const saved = JSON.parse(decodeURIComponent(matchMap[1]))?.[albumId];
      if (typeof saved === "string" && saved) return saved;
    } catch { /* Missing or unreadable grant. */ }
  }
  return undefined;
}

type AccessAlbum = Pick<typeof schema.albums.$inferSelect,
  "id" | "uid" | "permissionType" | "draft" | "encrypted" | "password" | "passwordVersion">;

// Every entry point applies all configured access requirements.
export async function albumAccess(c: AccessContext, album: AccessAlbum, unlockedIds?: ReadonlySet<number>, passwordVerified = false) {
  const user = c.get("user");
  const staff = user?.role === "admin" || user?.role === "superadmin";
  const privileged = staff || Boolean(user && user.id === album.uid);
  const hasPassword = album.permissionType === "password" || album.encrypted === 1 || Boolean(album.password);
  // A password grant expires separately from the account's permanent purchase.
  let isPurchased = false;
  if (album.permissionType === "points_required" && user && !privileged) {
    isPurchased = unlockedIds ? unlockedIds.has(album.id) : Boolean(await getDb(c.env.DB).query.albumUnlocks.findFirst({
      where: and(eq(schema.albumUnlocks.userId, user.id), eq(schema.albumUnlocks.albumId, album.id)),
    }));
  }
  let lockReason = album.draft === 1 && !staff ? "draft" : "";
  if (!privileged && !lockReason) {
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

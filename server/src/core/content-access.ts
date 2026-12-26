import type { Context } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "../db";
import type { Env, Variables } from "../types";
import { positiveId } from "./positive-id";
import { verifyAlbumGrant, verifyPostGrant } from "./auth";
import { contentDecision, requirements, requiresPassword, type AccessItem, type ContentKind, type Viewer } from "./content-policy";

type AccessContext = Context<{ Bindings: Env; Variables: Variables }>;
type Database = ReturnType<typeof getDb>;

// One bound JSON parameter per list, even for a 500-item metadata window.
// Only request receipts which the current viewer could actually need.
export async function purchasedIds(db: Database, kind: ContentKind, user: Viewer, items: readonly AccessItem[]) {
  const ids = new Set<number>();
  if (!user) return ids;
  const wanted = items.filter(item => {
    const rules = requirements(item, user);
    return rules.draftPassed && rules.needsPurchase;
  }).map(item => item.id);
  if (!wanted.length) return ids;
  const table = kind === "post" ? schema.postUnlocks : schema.albumUnlocks;
  const column = kind === "post" ? schema.postUnlocks.postId : schema.albumUnlocks.albumId;
  const rows = await db.select({ id: column }).from(table).where(and(
    eq(table.userId, user.id), sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(wanted)}))`,
  ));
  for (const row of rows) ids.add(row.id);
  return ids;
}

async function resolveAccess(
  kind: ContentKind, item: AccessItem, user: Viewer, db: () => Database, secret: string,
  grant: string | undefined, knownPurchases?: ReadonlySet<number>, passwordVerified = false,
) {
  const rules = requirements(item, user);
  if (!rules.draftPassed) return contentDecision(kind, rules, { verified: false, purchased: false });
  let purchased = false;
  if (user && rules.needsPurchase) {
    const ids = knownPurchases ?? await purchasedIds(db(), kind, user, [item]);
    purchased = ids.has(item.id);
  }

  let verified = passwordVerified;
  if (rules.needsPassword && !verified && grant) {
    const verify = kind === "post" ? verifyPostGrant : verifyAlbumGrant;
    verified = await verify(grant, item.id, item.passwordVersion ?? 1, user?.id ?? null, secret);
  }
  return contentDecision(kind, rules, { verified, purchased });
}

export function resolvePostAccess(
  post: AccessItem, user: Viewer, grant: string | undefined, db: Database,
  jwtSecret: string, unlockedIds?: ReadonlySet<number>,
) {
  return resolveAccess("post", post, user, () => db, jwtSecret, grant, unlockedIds);
}

export async function albumAccess(
  c: AccessContext, album: AccessItem, unlockedIds?: ReadonlySet<number>, passwordVerified = false,
) {
  const access = await resolveAccess(
    "album", album, c.get("user"), () => getDb(c.env.DB), c.env.JWT_SECRET,
    passwordVerified || !requiresPassword(album) ? undefined : extractAlbumGrant(c, album.id), unlockedIds, passwordVerified,
  );
  const { hasPassword, isPurchased, allGatesSatisfied: isUnlocked, lockReason } = access;
  return { hasPassword, isPurchased, isUnlocked, lockReason };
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

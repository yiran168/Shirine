import { isAccessMode, type ContentAccessMode } from "../../../shared/content-access";

export type AccessItem = {
  id: number;
  uid: number | null;
  permissionType: ContentAccessMode;
  draft: number;
  encrypted: number;
  password: string | null;
  passwordVersion: number;
};
export type Viewer = { id: number; role: string } | undefined;
export type ContentKind = "post" | "album";

// Use only fixed aliases from our own queries. A scheduled draft needs its
// access policy after release, while search and AI also require publication.
type Source = "" | "p." | "a.";
export function openAccessSql(table: Source = "") {
  return `${table}permission_type='public' AND ${table}encrypted=0 AND coalesce(${table}password,'')=''`;
}
export function publishedPublicSql(table: Source = "") {
  return `${table}draft=0 AND ${openAccessSql(table)}`;
}

export function requiresPassword(item: Pick<AccessItem, "permissionType" | "encrypted" | "password">) {
  return item.permissionType === "password" || Boolean(item.encrypted) || Boolean(item.password);
}

/** Only staff see unpublished drafts. Authorship can waive a password or a
 * purchase on published work but is never itself a purchase receipt. */
export function requirements(item: AccessItem, viewer: Viewer) {
  const staff = viewer?.role === "superadmin" || viewer?.role === "admin";
  const privileged = staff || (!!viewer && viewer.id === item.uid);
  const hasPassword = requiresPassword(item);
  return {
    hasPassword,
    // An unrecognized policy on a legacy row must never grant public access.
    draftPassed: staff || (item.draft === 0 && isAccessMode(item.permissionType)),
    needsPassword: !privileged && hasPassword,
    needsLogin: !privileged && item.permissionType === "login_required",
    needsPurchase: !privileged && item.permissionType === "points_required",
    signedIn: !!viewer,
  };
}

/** The legacy wire formats name the next required step differently for a
 * guest buying an item. The actual authorization decision is shared. */
export function contentDecision(
  kind: ContentKind,
  rules: ReturnType<typeof requirements>,
  evidence: { verified: boolean; purchased: boolean },
) {
  const { draftPassed, signedIn, hasPassword, needsPassword, needsLogin, needsPurchase } = rules;
  const isPurchased = needsPurchase && signedIn && evidence.purchased;
  const passwordPassed = !needsPassword || evidence.verified;
  const authPassed = !needsLogin || signedIn;
  const purchasePassed = !needsPurchase || isPurchased;
  const allGatesSatisfied = draftPassed && passwordPassed && authPassed && purchasePassed;
  const lockReason = !draftPassed ? "draft"
    : !passwordPassed ? "password_required"
    : !authPassed || (kind === "album" && needsPurchase && !signedIn) ? "login_required"
    : !purchasePassed ? "points_required" : "";
  return {
    hasPassword, isPurchased, draftPassed, passwordPassed, authPassed, purchasePassed,
    allGatesSatisfied, lockReason,
  } as const;
}

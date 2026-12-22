/** Only an explicit grant can reveal a protected cover. Older Workers may
 * still include image fields on locked records during a rolling deployment. */
type Access = {
  permissionType?: string;
  encrypted?: boolean | number;
  password?: unknown;
  protected?: boolean;
  requiresPassword?: boolean;
  isLocked?: boolean;
  isUnlocked?: boolean;
  lockReason?: string;
};

export function canShowCover(item: Access) {
  if (item.isLocked || item.lockReason || item.isUnlocked === false) return false;
  if (item.isUnlocked === true) return true;
  return !item.protected && !item.requiresPassword && !item.encrypted && !item.password
    && (!item.permissionType || item.permissionType === "public");
}

/** The server still decides access. A password grant belongs to an account
 * when membership or points are required, so sign in before asking for it. */
export function nextAccessStep(item: {
  permissionType?: string;
  isAuthenticated?: boolean;
  lockReason?: string;
}) {
  const { permissionType, lockReason } = item;
  if (!item.isAuthenticated && (permissionType === "login_required" || permissionType === "points_required")) {
    return "login_required";
  }
  if (lockReason) return lockReason;
  return permissionType === "login_required" || permissionType === "points_required"
    ? permissionType : "password_required";
}

/** Authorized images in an index also need revalidation on browser Back. */
export function hasProtectedCover(item: Access & { image?: unknown; hasMemberContent?: boolean }) {
  return Boolean(item.image && (item.hasMemberContent || !canShowCover({ ...item, isUnlocked: undefined })));
}

export function albumCover(item: Access & { cover?: string; coverFocus?: string; coverThumbnail?: string }) {
  if (!canShowCover(item)) return { cover: "", coverFocus: "", coverThumbnail: undefined };
  return {
    cover: item.cover || "",
    coverFocus: item.coverFocus || "",
    coverThumbnail: item.coverThumbnail || undefined,
  };
}
